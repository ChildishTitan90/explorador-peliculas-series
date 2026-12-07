import test from "node:test";
import assert from "node:assert/strict";
import { moviePrice } from "./pricing.js";
import { localDatabaseUrl } from "./databases.js";

const today = new Date("2026-12-06T12:00:00Z");
const movie = (id, release) => ({ kind: "movie", id, presentation: { release_date: release } });

test("los precios varían por película y antigüedad dentro de una escala de compra digital", () => {
  const catalogue = Array.from({ length: 20 }, (_, index) => moviePrice(movie(index + 1, "1999-03-31"), today));
  const premieres = Array.from({ length: 20 }, (_, index) => moviePrice(movie(index + 1, "2026-11-01"), today));
  assert.ok(new Set(catalogue).size >= 3);
  assert.ok(new Set(premieres).size >= 3);
  assert.ok(Math.max(...catalogue) < Math.min(...premieres));
  assert.ok([...catalogue, ...premieres].every(price => price >= 79 && price <= 329));
  assert.equal(moviePrice(movie(603, "1999-03-31"), today), moviePrice(movie(603, "1999-03-31"), today));
});

test("no permite comprar series ni películas futuras", () => {
  assert.throws(() => moviePrice({ kind: "tv", id: 1 }, today), error => error.status === 400);
  assert.throws(() => moviePrice(movie(1, "2099-01-01"), today), error => error.status === 409);
  assert.ok(Number.isFinite(moviePrice(movie(1, ""), today)));
});

test("la conexión rechaza servidores remotos y otras bases locales", () => {
  for (const url of ["postgresql://user:fake@example.invalid/cinepollis", "postgresql://user:fake@127.0.0.1/postgres",
    "https://localhost/cinepollis", "no-es-url"]) {
    assert.throws(() => localDatabaseUrl(url));
  }
  for (const host of ["127.0.0.1", "localhost", "[::1]"]) {
    assert.equal(localDatabaseUrl("postgresql://user:fake@" + host + "/cinepollis").pathname, "/cinepollis");
  }
});
