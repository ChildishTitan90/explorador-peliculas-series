import test from "node:test";
import assert from "node:assert/strict";
import { activityPage } from "./activity.js";
import { readCursor } from "./pagination.js";

test("la actividad conserva el contrato y pagina sin perder microsegundos", async () => {
  const rows = Array.from({ length: 21 }, (_, i) => ({
    id: "00000000-0000-4000-8000-" + String(i).padStart(12, "0"),
    actor: { username: "ana" }, title: { name: "Película" }, score: i === 0 ? "0" : "4.5",
    review: "Crítica actual", spoiler: false, published_at: new Date("2026-01-02T00:00:00Z"),
    cursor_date: "2026-01-02T00:00:00.123456Z", password_hash: "campo-no-publico",
  }));
  let parameters;
  const pool = { async query(sql, params) {
    assert.match(sql, /cinepollis.public_activity/);
    parameters = params;
    return { rows };
  } };
  const page = await activityPage(pool, null);
  assert.equal(page.entries.length, 20);
  assert.equal(page.entries[0].score, 0);
  assert.equal(Object.hasOwn(page.entries[0], "password_hash"), false);
  const cursor = readCursor(page.nextCursor);
  assert.equal(cursor.date, rows[19].cursor_date);
  assert.equal(cursor.id, rows[19].id);
  await activityPage(pool, cursor);
  assert.deepEqual(parameters, [cursor.date, cursor.id]);
});

test("rechaza cursores manipulados y no inventa una página siguiente", async () => {
  for (const value of ["!", "a".repeat(401), Buffer.from('{"id":"sql","date":"hoy"}').toString("base64url")]) {
    assert.throws(() => readCursor(value), error => error.status === 400);
  }
  const page = await activityPage({ query: async () => ({ rows: [] }) }, null);
  assert.deepEqual(page, { entries: [], nextCursor: null });
});
