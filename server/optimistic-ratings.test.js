import test from "node:test";
import assert from "node:assert/strict";
import { applyPendingRatings } from "../src/domain/optimisticRatings.js";

const movie = { id: 1, media_type: "movie", title: "Una película" };
const tv = { id: 1, media_type: "tv", title: "Una serie" };
const existing = { id: "real", item: movie, score: 3, review: "Anterior", spoiler: false,
  watchedAt: "2026-01-01", date: "2026-01-01", favorite: true, watchlist: false };
const change = (id, item, rating, remove = false, userId = "a") =>
  ({ id, item, rating, remove, userId, date: "2026-02-01" });
const first = change(1, movie, { score: 4, review: "Nueva", spoiler: true });
const second = change(2, movie, { score: 5, review: "Última", spoiler: false });
const remove = change(3, movie, null, true);

test("una crítica aparece enseguida y al fallar vuelve al último estado confirmado", () => {
  const pending = applyPendingRatings([existing], [first], "a");
  assert.equal(pending[0].review, "Nueva");
  assert.equal(pending[0].spoiler, true);
  assert.equal(pending[0].favorite, true);
  assert.deepEqual(applyPendingRatings([existing], [], "a"), [existing]);
});

test("cambios rápidos conservan el último intento al confirmar o fallar uno anterior", () => {
  assert.equal(applyPendingRatings([existing], [first, second], "a")[0].review, "Última");
  assert.equal(applyPendingRatings([{ ...existing, ...first.rating }], [second], "a")[0].review, "Última");
  assert.equal(applyPendingRatings([existing], [second], "a")[0].review, "Última");
  assert.equal(applyPendingRatings([{ ...existing, ...first.rating }], [], "a")[0].review, "Nueva");
  assert.equal(applyPendingRatings([existing], [first, second, remove], "a")[0].score, null);
});

test("una crítica nueva y los títulos con el mismo ID permanecen aislados por tipo y cuenta", () => {
  const add = change(4, tv, { score: 0, review: "Serie", spoiler: true });
  const entries = applyPendingRatings([existing], [add], "a");
  assert.equal(entries.length, 2);
  assert.equal(entries[0].score, 0);
  assert.equal(entries[1].review, "Anterior");
  assert.deepEqual(applyPendingRatings([existing], [add], "b"), [existing]);
  assert.deepEqual(applyPendingRatings([existing], [change(5, tv, null, true)], "a"), [existing]);
});
