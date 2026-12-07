import { getPostgres } from "./databases.js";
import { currentUser, readBody, originAllowed, fail, validateSession } from "./auth.js";
import { tmdbTitle } from "./tmdb.js";
import { storeTitle } from "./account.js";
import { moviePrice } from "./pricing.js";
import { readCursor, nextCursor, uuidPattern } from "./pagination.js";
import { savedCards, saveCard, removeCard, updateCard, paymentCard } from "./payment-cards.js";

function movieId(value) {
  if (typeof value === "string" && /^[1-9]\d*$/.test(value)) value = Number(value);
  if (!Number.isSafeInteger(value) || value <= 0) fail(400, "La película no es válida.");
  return value;
}

function movieItem(row) {
  return { ...row.presentation, id: Number(row.tmdb_id), media_type: "movie",
    title: row.title, poster_path: row.poster_path, backdrop_path: row.backdrop_path };
}

async function cartData(client, userId) {
  const { rows } = await client.query(
    `SELECT t.tmdb_id,t.title,t.poster_path,t.backdrop_path,t.presentation,
       p.unit_price,p.currency,p.active,
       EXISTS(SELECT 1 FROM cinepollis.purchase_items pi JOIN cinepollis.purchases sale ON sale.id=pi.purchase_id
         WHERE sale.user_id=$1 AND pi.title_id=t.id) AS owned
     FROM cinepollis.carts c JOIN cinepollis.cart_items ci ON ci.cart_id=c.id
     JOIN cinepollis.products p ON p.title_id=ci.title_id JOIN cinepollis.titles t ON t.id=p.title_id
     WHERE c.user_id=$1 ORDER BY ci.added_at,t.id`, [userId],
  );
  return { userId, currency: "MXN", simulated: true, itemCount: rows.length,
    totalAmount: rows.reduce((total, row) => total + Math.round(Number(row.unit_price) * 100), 0) / 100,
    canCheckout: rows.length > 0 && rows.every(row => row.active && !row.owned),
    items: rows.map(row => ({ item: movieItem(row), unitPrice: Number(row.unit_price),
      currency: row.currency, available: row.active, owned: row.owned })),
  };
}

async function purchaseData(client, userId, rows) {
  if (!rows.length) return [];
  const { rows: items } = await client.query(
    `SELECT pi.purchase_id,pi.title_snapshot,pi.unit_price,
       t.tmdb_id,t.title,t.poster_path,t.backdrop_path,t.presentation
     FROM cinepollis.purchase_items pi JOIN cinepollis.purchases p ON p.id=pi.purchase_id
     JOIN cinepollis.titles t ON t.id=pi.title_id
     WHERE p.user_id=$1 AND p.id=ANY($2::uuid[]) ORDER BY pi.title_snapshot,pi.title_id`,
    [userId, rows.map(row => row.id)],
  );
  return rows.map(row => ({ id: row.id, createdAt: row.created_at, status: row.status,
    paymentMethod: row.payment_method, paymentCard: row.payment_card_snapshot || null, simulated: true, currency: row.currency,
    totalAmount: Number(row.total_amount),
    items: items.filter(item => item.purchase_id === row.id).map(item => ({
      item: { ...movieItem(item), title: item.title_snapshot }, unitPrice: Number(item.unit_price),
    })),
  }));
}

async function onePurchase(client, userId, id) {
  const { rows } = await client.query(
    "SELECT * FROM cinepollis.purchases WHERE user_id=$1 AND id=$2", [userId, id],
  );
  if (!rows.length) fail(404, "La compra no existe.");
  return (await purchaseData(client, userId, rows))[0];
}

async function alreadyOwned(client, userId, titleId) {
  const { rows: [result] } = await client.query(
    `SELECT EXISTS(SELECT 1 FROM cinepollis.purchases p
     JOIN cinepollis.purchase_items pi ON pi.purchase_id=p.id WHERE p.user_id=$1 AND pi.title_id=$2) AS owned`,
    [userId, titleId],
  );
  return result.owned;
}

async function addMovie(client, userId, title) {
  const titleId = await storeTitle(client, title);
  if (await alreadyOwned(client, userId, titleId)) fail(409, "Ya compraste esta película.");
  await client.query(
    "INSERT INTO cinepollis.products(title_id,unit_price) VALUES($1,$2) ON CONFLICT(title_id) DO NOTHING",
    [titleId, moviePrice(title)],
  );
  const { rows: [product] } = await client.query(
    "SELECT active FROM cinepollis.products WHERE title_id=$1 FOR SHARE", [titleId],
  );
  if (!product.active) fail(409, "La película no está disponible para comprar.");
  const { rows: [cart] } = await client.query(
    `INSERT INTO cinepollis.carts(user_id) VALUES($1)
     ON CONFLICT(user_id) DO UPDATE SET user_id=excluded.user_id RETURNING id`, [userId],
  );
  const { rows: [size] } = await client.query(
    "SELECT count(*)::integer AS count,bool_or(title_id=$2) AS included FROM cinepollis.cart_items WHERE cart_id=$1",
    [cart.id, titleId],
  );
  if (size.count >= 50 && !size.included) fail(409, "El carrito admite hasta 50 películas.");
  await client.query(
    "INSERT INTO cinepollis.cart_items(cart_id,title_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [cart.id, titleId],
  );
}

async function removeMovie(client, userId, tmdbId) {
  await client.query("SELECT id FROM cinepollis.carts WHERE user_id=$1 FOR UPDATE", [userId]);
  await client.query(
    `DELETE FROM cinepollis.cart_items ci USING cinepollis.carts c,cinepollis.titles t
     WHERE ci.cart_id=c.id AND ci.title_id=t.id AND c.user_id=$1 AND t.kind='movie' AND t.tmdb_id=$2`,
    [userId, tmdbId],
  );
}

async function checkout(client, userId, key, cardId) {
  if (typeof key !== "string" || !uuidPattern.test(key)) fail(400, "Envía una clave UUID válida para esta compra.");
  const { rows: [previous] } = await client.query(
    "SELECT id FROM cinepollis.purchases WHERE user_id=$1 AND idempotency_key=$2", [userId, key],
  );
  if (previous) return onePurchase(client, userId, previous.id);
  const cart = await cartData(client, userId);
  if (!cart.itemCount) fail(409, "El carrito está vacío.");
  if (cart.items.some(item => item.owned)) fail(409, "Quita del carrito las películas que ya compraste.");
  if (!cart.canCheckout) fail(409, "Hay películas que ya no están disponibles.");
  const card = await paymentCard(client, userId, cardId);
  const { rows: [result] } = await client.query(
    "SELECT cinepollis.simulate_checkout($1,$2) AS id", [userId, key],
  );
  await client.query(
    "UPDATE cinepollis.purchases SET payment_card_id=$2,payment_card_snapshot=$3 WHERE id=$1 AND user_id=$4",
    [result.id, card.id, { brand: card.brand, last4: card.last4, label: card.label }, userId],
  );
  return onePurchase(client, userId, result.id);
}

async function quote(url, request) {
  const title = await tmdbTitle({ kind: "movie", id: movieId(url.searchParams.get("tmdbId")) });
  const calculated = moviePrice(title);
  const { rows: [stored] } = await getPostgres().query(
    `SELECT p.title_id,p.unit_price,p.active FROM cinepollis.products p JOIN cinepollis.titles t ON t.id=p.title_id
     WHERE t.kind='movie' AND t.tmdb_id=$1`, [title.id],
  );
  const user = await currentUser(request);
  const owned = Boolean(user && stored && await alreadyOwned(getPostgres(), user.id, stored.title_id));
  return { tmdbId: title.id, title: title.title, currency: "MXN", simulated: true, owned,
    unitPrice: stored ? Number(stored.unit_price) : calculated, available: stored?.active ?? true };
}

export default async function shop(request, response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  const url = new URL(request.url, "http://localhost");
  const action = url.pathname.split("/").pop();
  const allowed = { product: ["GET"], cart: ["GET", "POST"], remove: ["POST"],
    clear: ["POST"], checkout: ["POST"], purchases: ["GET"], purchase: ["GET"], cards: ["GET", "POST"], "remove-card": ["POST"], "update-card": ["POST"] };
  let client;
  try {
    if (!Object.hasOwn(allowed, action) || !allowed[action].includes(request.method)) {
      fail(405, "Método o ruta no admitidos.");
    }
    if (action === "product") {
      response.end(JSON.stringify(await quote(url, request)));
      return;
    }
    const user = await currentUser(request);
    if (!user) fail(401, "Inicia sesión para consultar tu carrito y tus compras.");
    const writing = request.method === "POST";
    if (writing && !originAllowed(request)) fail(403, "Origen de solicitud no permitido.");
    const body = writing ? await readBody(request) : null;
    if (body && Object.hasOwn(body, "userId") && body.userId !== user.id) {
      fail(409, "La cuenta cambió. Recarga tus datos antes de guardar.");
    }
    let title;
    if (action === "cart" && writing) {
      if (body.title?.kind !== "movie") fail(400, "Solo se pueden comprar películas individuales.");
      title = await tmdbTitle({ kind: "movie", id: movieId(body.title.id) });
      moviePrice(title);
    }
    const cursor = action === "purchases" ? readCursor(url.searchParams.get("cursor")) : null;
    client = await getPostgres().connect();
    await client.query("BEGIN");
    await validateSession(client, request, user.id);
    let result;
    if (action === "cards") {
      result = writing ? await saveCard(client, user.id, body) : { cards: await savedCards(client, user.id) };
    } else if (action === "remove-card") {
      result = await removeCard(client, user.id, body.cardId);
    } else if (action === "update-card") {
      result = await updateCard(client, user.id, body);
    } else if (action === "cart") {
      if (writing) await addMovie(client, user.id, title);
      result = await cartData(client, user.id);
    } else if (action === "remove" || action === "clear") {
      if (action === "remove") await removeMovie(client, user.id, movieId(body.tmdbId));
      else {
        await client.query("SELECT id FROM cinepollis.carts WHERE user_id=$1 FOR UPDATE", [user.id]);
        await client.query(
          "DELETE FROM cinepollis.cart_items ci USING cinepollis.carts c WHERE ci.cart_id=c.id AND c.user_id=$1", [user.id],
        );
      }
      result = await cartData(client, user.id);
    } else if (action === "checkout") {
      result = { purchase: await checkout(client, user.id, body.idempotencyKey, body.cardId) };
    } else if (action === "purchase") {
      const id = url.searchParams.get("id");
      if (!id || !uuidPattern.test(id)) fail(400, "La compra no es válida.");
      result = { purchase: await onePurchase(client, user.id, id) };
    } else {
      const { rows } = await client.query(
        `SELECT *,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_date
         FROM cinepollis.purchases WHERE user_id=$1
         AND ($2::timestamptz IS NULL OR (created_at,id)<($2::timestamptz,$3::uuid))
         ORDER BY created_at DESC,id DESC LIMIT 21`, [user.id, cursor?.date || null, cursor?.id || null],
      );
      result = { purchases: await purchaseData(client, user.id, rows.slice(0, 20)), nextCursor: nextCursor(rows, 20) };
    }
    await client.query("COMMIT");
    response.end(JSON.stringify(result));
  } catch (error) {
    await client?.query("ROLLBACK").catch(() => {});
    const known = error.code === "P0001" && ["El carrito esta vacio", "Hay peliculas que ya no estan disponibles"].includes(error.message);
    response.statusCode = error.status || (known ? 409 : 503);
    response.end(JSON.stringify({ error: error.status || known ? error.message : "No pudimos completar la operación. Intenta nuevamente." }));
  } finally { client?.release(); }
}
