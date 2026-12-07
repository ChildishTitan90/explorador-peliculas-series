import { fail } from "./auth.js";
import { demoCardByCode, expiryValid } from "../src/domain/paymentCards.js";
import { uuidPattern } from "./pagination.js";

function cardDetails(body) {
  const holder = typeof body.holderName === "string" ? body.holderName.trim().replace(/\s+/g, " ").toUpperCase() : "";
  const label = typeof body.label === "string" ? body.label.trim() : "Mi tarjeta";
  if ([...holder].length < 2 || [...holder].length > 60) fail(400, "El nombre de la tarjeta admite de 2 a 60 caracteres.");
  if (!label || [...label].length > 30) fail(400, "El alias admite de 1 a 30 caracteres.");
  if (!expiryValid(body.expiryMonth, body.expiryYear)) fail(400, "La fecha de vencimiento no es válida o ya pasó.");
  return { holder, label, month: body.expiryMonth, year: body.expiryYear };
}

export function cardMetadata(body) {
  const allowed = ["userId","demoCardCode","holderName","expiryMonth","expiryYear","label"];
  if (Object.keys(body).some(key => !allowed.includes(key))) fail(400, "Envía solo los datos de la tarjeta de prueba, sin número completo ni CVV.");
  const demo = demoCardByCode(body.demoCardCode);
  if (!demo) fail(400, "Elige una tarjeta de prueba válida.");
  return { code: demo.code, brand: demo.brand, last4: demo.last4, ...cardDetails(body) };
}

export function cardUpdateMetadata(body) {
  const allowed = ["userId","cardId","holderName","expiryMonth","expiryYear","label"];
  if (Object.keys(body).some(key => !allowed.includes(key))) fail(400, "Envía solo nombre, alias y vencimiento de la tarjeta.");
  if (typeof body.cardId !== "string" || !uuidPattern.test(body.cardId)) fail(400, "La tarjeta no es válida.");
  return cardDetails(body);
}

export async function savedCards(client, userId) {
  const { rows } = await client.query(
    `SELECT id,brand,last4,holder_name,label,expiry_month,expiry_year,
     (expiry_year,expiry_month)<(extract(year FROM cinepollis.today_mx())::int,extract(month FROM cinepollis.today_mx())::int) AS expired
     FROM cinepollis.payment_cards WHERE user_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC,id`, [userId],
  );
  return rows.map(row => ({ id: row.id, brand: row.brand, last4: row.last4, holderName: row.holder_name,
    label: row.label, expiryMonth: row.expiry_month, expiryYear: row.expiry_year, expired: row.expired, simulated: true }));
}

export async function saveCard(client, userId, body) {
  const card = cardMetadata(body);
  let result;
  try {
    result = await client.query(
      `INSERT INTO cinepollis.payment_cards(user_id,demo_card_code,brand,last4,holder_name,label,expiry_month,expiry_year)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [userId,card.code,card.brand,card.last4,card.holder,card.label,card.month,card.year],
    );
  } catch (error) {
    if (error.code === "23505") fail(409, "Esta tarjeta ya está registrada.");
    throw error;
  }
  return { cardId: result.rows[0].id, cards: await savedCards(client, userId) };
}

export async function removeCard(client, userId, cardId) {
  if (typeof cardId !== "string" || !uuidPattern.test(cardId)) fail(400, "La tarjeta no es válida.");
  const result = await client.query(
    "UPDATE cinepollis.payment_cards SET deleted_at=clock_timestamp() WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL RETURNING id",
    [cardId, userId],
  );
  if (!result.rowCount) fail(404, "La tarjeta no está disponible.");
  return { cards: await savedCards(client, userId) };
}

export async function updateCard(client, userId, body) {
  const card = cardUpdateMetadata(body);
  let result;
  try {
    result = await client.query(
      `UPDATE cinepollis.payment_cards SET holder_name=$3,label=$4,expiry_month=$5,expiry_year=$6
       WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL RETURNING id`,
      [body.cardId,userId,card.holder,card.label,card.month,card.year],
    );
  } catch (error) {
    if (error.code === "23505") fail(409, "Ya tienes otra tarjeta registrada con esos datos.");
    throw error;
  }
  if (!result.rowCount) fail(404, "La tarjeta no está disponible.");
  return { cardId: result.rows[0].id, cards: await savedCards(client, userId) };
}

export async function paymentCard(client, userId, cardId) {
  if (typeof cardId !== "string" || !uuidPattern.test(cardId)) fail(400, "Selecciona una tarjeta para continuar.");
  const { rows: [card] } = await client.query(
    "SELECT id,brand,last4,label,expiry_month,expiry_year FROM cinepollis.payment_cards WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL FOR SHARE",
    [cardId,userId],
  );
  if (!card) fail(404, "La tarjeta no está disponible.");
  if (!expiryValid(card.expiry_month, card.expiry_year)) fail(409, "La tarjeta venció. Selecciona otra.");
  return card;
}
