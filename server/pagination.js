import { fail } from "./auth.js";

export const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function readCursor(value) {
  if (!value) return null;
  try {
    if (value.length > 400 || !/^[\w-]+$/.test(value)) throw Error();
    const cursor = JSON.parse(Buffer.from(value, "base64url").toString());
    if (typeof cursor.id !== "string" || !uuidPattern.test(cursor.id)
      || typeof cursor.date !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(cursor.date)
      || !Number.isFinite(Date.parse(cursor.date))) throw Error();
    return cursor;
  } catch { fail(400, "La página solicitada no es válida."); }
}

export function nextCursor(rows, pageSize) {
  if (rows.length <= pageSize) return null;
  const last = rows[pageSize - 1];
  // Conservar los microsegundos de PostgreSQL evita saltos al paginar.
  return Buffer.from(JSON.stringify({ id: last.id, date: last.cursor_date })).toString("base64url");
}
