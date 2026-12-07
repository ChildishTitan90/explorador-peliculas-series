import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";

test("carrito, compras y actividad con HTTP y PostgreSQL reales", { skip: !process.env.TEST_DATABASE_URL }, async (t) => {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  assert.match(url.pathname, /^\/cinepollis_test_[a-z0-9_]+$/);
  process.env.DATABASE_URL = url.toString();
  process.env.DATABASE_SSL_MODE = "disable";
  process.env.AUTH_TEST_CAPTCHA = "true";
  process.env.APP_ORIGIN = "http://localhost:5173";
  process.env.TMDB_API_KEY = "fixture-local";
  delete process.env.TMDB_READ_TOKEN;
  const fetchReal = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (input, options) => {
    const target = String(input);
    if (target === "https://challenges.cloudflare.com/turnstile/v0/siteverify") return Promise.resolve(Response.json({ success: true }));
    if (target.startsWith("https://api.themoviedb.org/3/")) {
      const id = Number(new URL(target).pathname.split("/").pop());
      if (![900001, 900002, 900003, 900004].includes(id)) return Promise.resolve(Response.json({}, { status: 404 }));
      return Promise.resolve(Response.json({ id, title: "Película local " + id,
        release_date: id === 900004 ? "2099-01-01" : id === 900003 ? new Date().toISOString().slice(0, 10) : id === 900002 ? "2018-03-01" : "1999-03-31",
        genres: [], vote_average: 8 }));
    }
    return fetchReal(input, options);
  });
  const { default: app } = await import("./app.js");
  const { getPostgres, closeDatabases } = await import("./databases.js");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const root = "http://127.0.0.1:" + server.address().port;
  let cardA, secondCardA, cardB;
  const request = async (path, { cookie, body, origin = process.env.APP_ORIGIN, method = body ? "POST" : "GET" } = {}) => {
    if (path === "/api/shop/checkout" && body && cardA) body = { cardId: cardA, ...body };
    const response = await fetch(root + path, { method,
      headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, data: await response.json(), headers: response.headers };
  };
  const suffix = randomBytes(5).toString("hex");
  const people = [];
  let cookieA, cookieB, userA, userB, firstPurchase, initialTotal, firstPrice;
  const add = (id, extra = {}) => request("/api/shop/cart", { cookie: cookieA,
    body: { title: { kind: "movie", id }, ...extra } });
  try {
    for (const label of ["a", "b"]) {
      const person = { username: "shop_" + label + "_" + suffix, displayName: "Prueba compras",
        email: label + "_" + suffix + "@example.test", password: randomBytes(24).toString("hex"), captchaToken: "fixture" };
      assert.equal((await request("/api/auth/register", { body: person })).status, 200);
      const login = await request("/api/auth/login", { body: person });
      assert.equal(login.status, 200);
      people.push({ user: login.data.user, cookie: login.headers.get("set-cookie").split(";")[0] });
    }
    [{ user: userA, cookie: cookieA }, { user: userB, cookie: cookieB }] = people;
    await t.test("guarda varias tarjetas sin PAN/CVV y protege las tarjetas ajenas", async () => {
      const body = { demoCardCode: "visa", holderName: "Alicia de Prueba", label: "Personal",
        expiryMonth: 12, expiryYear: new Date().getUTCFullYear() + 2 };
      const first = await request("/api/shop/cards", { cookie: cookieA, body });
      assert.equal(first.status, 200, JSON.stringify(first.data));
      cardA = first.data.cardId;
      const second = await request("/api/shop/cards", { cookie: cookieA, body: { ...body, demoCardCode: "mastercard", label: "Para cine" } });
      assert.equal(second.status, 200); secondCardA = second.data.cardId;
      const other = await request("/api/shop/cards", { cookie: cookieB, body: { ...body, holderName: "Bruno de Prueba" } });
      cardB = other.data.cardId;
      assert.equal((await request("/api/shop/cards", { cookie: cookieA })).data.cards.length, 2);
      assert.equal((await request("/api/shop/cards", { cookie: cookieB })).data.cards.length, 1);
      assert.equal((await request("/api/shop/cards")).status, 401);
      assert.equal((await request("/api/shop/remove-card", { cookie: cookieA, body: { cardId: cardB } })).status, 404);
      assert.equal((await request("/api/shop/cards", { cookie: cookieA, body })).status, 409);
      for (const field of ["cvv","number"]) assert.equal((await request("/api/shop/cards", { cookie: cookieA, body: { ...body, [field]: "123" } })).status, 400);
      const { rows: [stored] } = await getPostgres().query("SELECT to_jsonb(c) AS data FROM cinepollis.payment_cards c WHERE id=$1", [cardA]);
      assert.equal(stored.data.last4, "4242");
      assert.equal(Object.hasOwn(stored.data, "cvv"), false);
      assert.equal(Object.hasOwn(stored.data, "number"), false);
      assert.ok(!JSON.stringify(stored.data).includes("4242424242424242"));
    });
    await t.test("edita solo tarjetas propias y vigentes sin duplicarlas ni cambiar sus números", async () => {
      const body = { cardId: secondCardA, holderName: " Alicia   Renovada ", label: "Cine actualizado",
        expiryMonth: 11, expiryYear: new Date().getUTCFullYear() + 3 };
      const edit = extra => request("/api/shop/update-card", { cookie: cookieA, body: { ...body, ...extra } });
      assert.equal((await request("/api/shop/update-card", { body })).status, 401);
      assert.equal((await request("/api/shop/update-card", { cookie: cookieA, body, origin: "https://otro.invalid" })).status, 403);
      assert.equal((await edit({ userId: userB.id })).status, 409);
      assert.equal((await edit({ cardId: cardB })).status, 404);
      assert.equal((await edit({ expiryYear: 2000 })).status, 400);
      for (const field of ["cvv", "number", "demoCardCode", "brand", "last4"]) assert.equal((await edit({ [field]: "123" })).status, 400);
      const result = await edit({});
      assert.equal(result.status, 200, JSON.stringify(result.data));
      assert.equal(result.data.cardId, secondCardA);
      assert.equal(result.data.cards.length, 2);
      const changed = result.data.cards.find(card => card.id === secondCardA);
      assert.equal(changed.holderName, "ALICIA RENOVADA");
      assert.equal(changed.label, body.label); assert.equal(changed.expiryMonth, 11); assert.equal(changed.expiryYear, body.expiryYear);
      assert.equal(changed.brand, "Mastercard"); assert.equal(changed.last4, "4444");
      assert.equal((await request("/api/shop/cards", { cookie: cookieA })).data.cards.find(card => card.id === secondCardA).label, body.label);
      const extra = await request("/api/shop/cards", { cookie: cookieA, body: { demoCardCode: "visa", holderName: "Auxiliar", label: "Temporal",
        expiryMonth: 12, expiryYear: new Date().getUTCFullYear() + 2 } });
      assert.equal(extra.status, 200);
      assert.equal((await edit({ cardId: extra.data.cardId, holderName: "Alicia de Prueba", expiryMonth: 12, expiryYear: new Date().getUTCFullYear() + 2 })).status, 409);
      await request("/api/shop/remove-card", { cookie: cookieA, body: { cardId: extra.data.cardId } });
      assert.equal((await edit({ cardId: extra.data.cardId })).status, 404);
    });
    await t.test("cotiza importes variados y no vende películas futuras ni inexistentes", async () => {
      const quotes = await Promise.all([900001,900002,900003].map(id => request("/api/shop/product?tmdbId=" + id)));
      assert.ok(quotes.every(result => result.status === 200));
      assert.ok(quotes.every(result => result.data.unitPrice >= 79 && result.data.unitPrice <= 329));
      assert.ok(new Set(quotes.map(result => result.data.unitPrice)).size >= 2);
      firstPrice = quotes[0].data.unitPrice;
      assert.equal((await request("/api/shop/product?tmdbId=900004")).status, 409);
      assert.equal((await request("/api/shop/product?tmdbId=999999")).status, 404);
      assert.equal((await request("/api/shop/product?tmdbId=abc")).status, 400);
    });
    await t.test("protege sesión, origen y cuenta; ignora precios enviados por el cliente", async () => {
      assert.equal((await request("/api/shop/cart")).status, 401);
      assert.equal((await request("/api/shop/cart", { cookie: cookieA, body: {}, origin: "https://otro.invalid" })).status, 403);
      assert.equal((await add(900001, { userId: userB.id })).status, 409);
      assert.equal((await request("/api/shop/cart", { cookie: cookieA, body: { title: { kind: "tv", id: 1 } } })).status, 400);
      const added = await add(900001, { unitPrice: 0.01, totalAmount: 0.01 });
      assert.equal(added.status, 200, JSON.stringify(added.data));
      assert.equal(added.data.totalAmount, firstPrice);
      assert.equal((await request("/api/shop/cart", { cookie: cookieB })).data.itemCount, 0);
    });
    await t.test("agregar repetido no duplica, quitar y vaciar afectan solo al dueño", async () => {
      const repeated = await Promise.all([add(900001), add(900001)]);
      assert.ok(repeated.every(result => result.status === 200 && result.data.itemCount === 1));
      assert.equal((await add(900002)).data.itemCount, 2);
      assert.equal((await request("/api/shop/remove", { cookie: cookieA, body: { tmdbId: 900002 } })).data.itemCount, 1);
      assert.equal((await request("/api/shop/clear", { cookie: cookieA, body: {} })).data.itemCount, 0);
      await add(900001); await add(900002);
      await closeDatabases();
      const restored = await request("/api/shop/cart", { cookie: cookieA });
      assert.equal(restored.data.itemCount, 2);
      initialTotal = restored.data.totalAmount;
    });
    await t.test("una película inactiva impide toda la compra y conserva el carrito", async () => {
      const pool = getPostgres();
      await pool.query("UPDATE cinepollis.products SET active=false WHERE title_id=(SELECT id FROM cinepollis.titles WHERE kind='movie' AND tmdb_id=900002)");
      const result = await request("/api/shop/checkout", { cookie: cookieA, body: { idempotencyKey: randomUUID() } });
      assert.equal(result.status, 409);
      assert.equal((await request("/api/shop/cart", { cookie: cookieA })).data.itemCount, 2);
      assert.equal((await request("/api/shop/purchases", { cookie: cookieA })).data.purchases.length, 0);
      await pool.query("UPDATE cinepollis.products SET active=true WHERE title_id=(SELECT id FROM cinepollis.titles WHERE kind='movie' AND tmdb_id=900002)");
    });
    await t.test("solo permite pagar con tarjeta propia y vigente", async () => {
      const key = randomUUID();
      assert.equal((await request("/api/shop/checkout", { cookie: cookieA, body: { idempotencyKey: key, cardId: cardB } })).status, 404);
      await getPostgres().query("UPDATE cinepollis.payment_cards SET expiry_year=2000 WHERE id=$1", [cardA]);
      assert.equal((await request("/api/shop/checkout", { cookie: cookieA, body: { idempotencyKey: key } })).status, 409);
      await getPostgres().query("UPDATE cinepollis.payment_cards SET expiry_year=$2 WHERE id=$1", [cardA,new Date().getUTCFullYear()+2]);
      assert.equal((await request("/api/shop/cart", { cookie: cookieA })).data.itemCount, 2);
    });
    await t.test("dos confirmaciones simultáneas producen una sola compra e importes del servidor", async () => {
      const idempotencyKey = randomUUID();
      const results = await Promise.all([1,2].map(() => request("/api/shop/checkout", {
        cookie: cookieA, body: { idempotencyKey, totalAmount: 0.01 },
      })));
      assert.ok(results.every(result => result.status === 200), JSON.stringify(results));
      assert.equal(results[0].data.purchase.id, results[1].data.purchase.id);
      firstPurchase = results[0].data.purchase;
      assert.equal(firstPurchase.totalAmount, initialTotal);
      assert.equal(firstPurchase.items.length, 2);
      assert.equal(firstPurchase.paymentMethod, "simulated");
      assert.deepEqual(firstPurchase.paymentCard, { brand: "Visa", last4: "4242", label: "Personal" });
      assert.equal((await request("/api/shop/cart", { cookie: cookieA })).data.itemCount, 0);
      assert.equal((await request("/api/shop/purchases", { cookie: cookieA })).data.purchases.length, 1);
      assert.equal((await add(900001)).status, 409);
      assert.equal((await request("/api/shop/product?tmdbId=900001", { cookie: cookieA })).data.owned, true);
      assert.equal((await request("/api/shop/product?tmdbId=900001", { cookie: cookieB })).data.owned, false);
      await add(900003);
      assert.equal((await request("/api/shop/checkout", { cookie: cookieA, body: { idempotencyKey } })).data.purchase.id, firstPurchase.id);
      assert.equal((await request("/api/shop/cart", { cookie: cookieA })).data.itemCount, 1);
      assert.equal((await request("/api/shop/checkout", { cookie: cookieA, body: { idempotencyKey: randomUUID() } })).status, 200);
    });
    await t.test("el historial conserva precios originales y no expone compras ajenas", async () => {
      assert.equal((await request("/api/shop/purchase?id=" + firstPurchase.id, { cookie: cookieB })).status, 404);
      assert.equal((await request("/api/shop/purchases", { cookie: cookieB })).data.purchases.length, 0);
      await getPostgres().query("UPDATE cinepollis.products SET unit_price=unit_price+10 WHERE title_id=(SELECT id FROM cinepollis.titles WHERE kind='movie' AND tmdb_id=900001)");
      const stored = await request("/api/shop/purchase?id=" + firstPurchase.id, { cookie: cookieA });
      assert.equal(stored.data.purchase.totalAmount, initialTotal);
      assert.equal(stored.data.purchase.items.find(row => row.item.id === 900001).unitPrice, firstPrice);
      const history = await request("/api/shop/purchases", { cookie: cookieA });
      assert.equal(history.data.purchases.length, 2);
      assert.equal(history.data.nextCursor, null);
      assert.equal((await request("/api/shop/checkout", { cookie: cookieA, body: { idempotencyKey: "incorrecta" } })).status, 400);
      assert.equal((await request("/api/shop/checkout", { cookie: cookieA, body: { idempotencyKey: randomUUID() } })).status, 409);
    });
    await t.test("editar una tarjeta conserva los datos originales de los comprobantes", async () => {
      const changed = await request("/api/shop/update-card", { cookie: cookieA, body: { cardId: cardA,
        holderName: "Alicia de Prueba", label: "Personal renovada", expiryMonth: 12, expiryYear: new Date().getUTCFullYear() + 3 } });
      assert.equal(changed.status, 200);
      assert.equal(changed.data.cards.find(card => card.id === cardA).label, "Personal renovada");
      const old = await request("/api/shop/purchase?id=" + firstPurchase.id, { cookie: cookieA });
      assert.deepEqual(old.data.purchase.paymentCard, { brand: "Visa", last4: "4242", label: "Personal" });
    });
    await t.test("quitar una tarjeta conserva el comprobante e impide reutilizarla", async () => {
      assert.equal((await request("/api/shop/remove-card", { cookie: cookieA, body: { cardId: cardA } })).status, 200);
      assert.equal((await request("/api/shop/cards", { cookie: cookieA })).data.cards.length, 1);
      const old = await request("/api/shop/purchase?id=" + firstPurchase.id, { cookie: cookieA });
      assert.equal(old.data.purchase.paymentCard.last4, "4242");
      const { rows: [purchase] } = await getPostgres().query("SELECT idempotency_key FROM cinepollis.purchases WHERE id=$1", [firstPurchase.id]);
      assert.equal((await request("/api/shop/checkout", { cookie: cookieA, body: { idempotencyKey: purchase.idempotency_key } })).data.purchase.id, firstPurchase.id);
      await assert.rejects(getPostgres().query("UPDATE cinepollis.purchases SET payment_card_id=$2 WHERE id=$1", [firstPurchase.id,cardB]), error => error.code === "23503");
      await assert.rejects(getPostgres().query("UPDATE cinepollis.purchases SET payment_card_snapshot=payment_card_snapshot || '{\"cvv\":\"123\"}'::jsonb WHERE id=$1", [firstPurchase.id]), error => error.code === "23514");
      cardA = secondCardA;
    });
    await t.test("críticas y privacidad actualizan Actividad sin sincronización externa", async () => {
      const title = { kind: "movie", id: 900001 };
      const rate = review => request("/api/account/rating", { cookie: cookieA,
        body: { userId: userA.id, title, score: 0, review, spoiler: true } });
      assert.equal((await rate("Crítica pública")).status, 200);
      const own = data => data.entries.filter(row => row.actor.username === userA.username);
      let feed = await request("/api/activity");
      assert.equal(feed.status, 200);
      assert.equal(own(feed.data)[0].score, 0);
      await rate("Crítica editada");
      assert.equal(own((await request("/api/activity")).data)[0].review, "Crítica editada");
      await request("/api/account/privacy", { cookie: cookieA, body: { userId: userA.id, publicHistory: false } });
      assert.equal(own((await request("/api/activity")).data).length, 0);
      await request("/api/account/privacy", { cookie: cookieA, body: { userId: userA.id, publicHistory: true } });
      assert.equal(own((await request("/api/activity")).data).length, 1);
      await request("/api/account/rating", { cookie: cookieA, body: { userId: userA.id, title, remove: true } });
      assert.equal(own((await request("/api/activity")).data).length, 0);
    });
  } finally {
    await new Promise(resolve => { server.close(resolve); server.closeIdleConnections(); });
    const ids = people.map(person => person.user.id);
    if (ids.length) {
      const pool = getPostgres();
      await pool.query("DELETE FROM cinepollis.purchase_items WHERE purchase_id IN(SELECT id FROM cinepollis.purchases WHERE user_id=ANY($1::uuid[]))", [ids]);
      await pool.query("DELETE FROM cinepollis.purchases WHERE user_id=ANY($1::uuid[])", [ids]);
      await pool.query("DELETE FROM cinepollis.users WHERE id=ANY($1::uuid[])", [ids]);
    }
    await closeDatabases();
  }
});
