import test from "node:test";
import assert from "node:assert/strict";
import { seasonRatingSummary, seriesRatingSummary, ratingSummaries } from "../src/domain/ratingSummary.js";

const entry = (kind, score, season = 1, seriesId = 1399) => ({
  score, item: { media_type: kind, seriesId, season },
});

test("la nota general respalda la temporada sin episodios calificados, incluido cero", () => {
  assert.deepEqual(seasonRatingSummary([entry("season", 0)], 1399, 1),
    { generalScore: 0, ratedEpisodes: 0, score: 0, source: "season" });
  assert.equal(seasonRatingSummary([], 1399, 1).score, null);
});

test("los episodios sustituyen la nota general al calcular el promedio, sin duplicarla", () => {
  const entries = [entry("season", 1), entry("episode", 5), entry("episode", 4)];
  assert.deepEqual(seasonRatingSummary(entries, 1399, 1),
    { generalScore: 1, ratedEpisodes: 2, score: 4.5, source: "episodes" });
  assert.equal(seriesRatingSummary(entries, 1399).score, 4.5);
});

test("editar y retirar episodios recalcula el promedio y recupera la nota general", () => {
  const general = entry("season", 3.5);
  assert.equal(seasonRatingSummary([general, entry("episode", 5), entry("episode", 3)], 1399, 1).score, 4);
  assert.equal(seasonRatingSummary([general, entry("episode", 5), entry("episode", null)], 1399, 1).score, 5);
  assert.equal(seasonRatingSummary([general, entry("episode", null)], 1399, 1).score, 3.5);
});

test("las temporadas y series se mantienen separadas y cero cuenta como episodio calificado", () => {
  const entries = [entry("season", 4), entry("episode", 0), entry("episode", 5, 2), entry("episode", 5, 1, 999)];
  assert.equal(seasonRatingSummary(entries, 1399, 1).score, 0);
  assert.equal(seasonRatingSummary(entries, 1399, 1).ratedEpisodes, 1);
  assert.equal(seriesRatingSummary(entries, 1399).score, 2.5);
});

test("el promedio de serie conserva el peso de los episodios y usa el respaldo de otras temporadas", () => {
  const entries = [entry("season", 1), entry("episode", 5), entry("episode", 3), entry("season", 3, 2)];
  assert.deepEqual(seriesRatingSummary(entries, 1399), { score: 3.67, ratedEpisodes: 2 });
  const result = ratingSummaries(entries);
  assert.equal(result.seasonScores.length, 2);
  assert.equal(result.seasonScores[0].score, 4);
  assert.equal(result.seasonScores[1].score, 3);
});

test("la media redondea a centésimas sin perder los límites de media estrella", () => {
  const entries = Array.from({ length: 100 }, (_, i) => entry("episode", i === 0 ? 1.5 : 1));
  assert.equal(seasonRatingSummary(entries, 1399, 1).score, 1.01);
});
