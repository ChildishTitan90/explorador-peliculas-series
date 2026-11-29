import test from "node:test";
import assert from "node:assert/strict";
import { tmdbTitle } from "./tmdb.js";

test("valida la temporada contra TMDb y obtiene los metadatos de su serie", async t => {
  const oldKey = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = "fixture";
  t.after(() => { if (oldKey === undefined) delete process.env.TMDB_API_KEY; else process.env.TMDB_API_KEY = oldKey; });
  const paths = [];
  t.mock.method(globalThis, "fetch", async input => {
    const path = new URL(input).pathname;
    paths.push(path);
    return Response.json(path.endsWith("/season/1")
      ? { id: 3624, season_number: 1, name: "Temporada 1", air_date: "2011-04-17", poster_path: "/season.jpg" }
      : { id: 1399, name: "Juego de tronos", backdrop_path: "/series.jpg", genres: [{ id: 18 }] });
  });
  const result = await tmdbTitle({ kind: "season", id: 3624, seriesId: 1399, season: 1 });
  assert.deepEqual(paths.sort(), ["/3/tv/1399", "/3/tv/1399/season/1"]);
  assert.equal(result.title, "Juego de tronos · Temporada 1");
  assert.equal(result.seriesId, 1399);
  assert.equal(result.season, 1);
  assert.equal(result.episode, null);
  assert.equal(result.backdrop, "/series.jpg");
  assert.deepEqual(result.presentation.genre_ids, [18]);
});

test("rechaza temporadas con identidad incompleta antes de consultar TMDb", async t => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return Response.json({}); });
  for (const identity of [
    { kind: "season", id: 3624 }, { kind: "season", id: 3624, seriesId: 1399, season: -1 },
    { kind: "season", id: "3624", seriesId: 1399, season: 1 },
    { kind: "episode", id: 63056, seriesId: 1399, season: 1, episode: 0 },
  ]) await assert.rejects(tmdbTitle(identity), error => error.status === 400);
  assert.equal(calls, 0);
});

test("rechaza un identificador de temporada ajeno a la posición solicitada", async t => {
  const oldKey = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = "fixture";
  t.after(() => { if (oldKey === undefined) delete process.env.TMDB_API_KEY; else process.env.TMDB_API_KEY = oldKey; });
  t.mock.method(globalThis, "fetch", async input => Response.json(new URL(input).pathname.endsWith("/season/1")
    ? { id: 999, season_number: 1, name: "Otra" } : { id: 1399, name: "Serie" }));
  await assert.rejects(tmdbTitle({ kind: "season", id: 3624, seriesId: 1399, season: 1 }), error => error.status === 400);
});

test("conserva la distinción entre título inexistente y servicio no disponible", async t => {
  const oldKey = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = "fixture";
  t.after(() => { if (oldKey === undefined) delete process.env.TMDB_API_KEY; else process.env.TMDB_API_KEY = oldKey; });
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json({}, { status: 404 }));
  await assert.rejects(tmdbTitle({ kind: "movie", id: 1 }), error => error.status === 404);
  mock.mock.mockImplementation(async () => Response.json({}, { status: 503 }));
  await assert.rejects(tmdbTitle({ kind: "movie", id: 1 }), error => error.status === 503);
});
