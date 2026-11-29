import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";

test("cuentas y funciones sociales con PostgreSQL real", { skip: !process.env.TEST_DATABASE_URL }, async (t) => {
  const database = new URL(process.env.TEST_DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname), "Usa una base local de pruebas.");
  assert.match(database.pathname, /^\/cinepollis_test_[a-z0-9_]+$/, "La base debe llamarse cinepollis_test_...");
  process.env.DATABASE_URL = database.toString();
  process.env.DATABASE_SSL_MODE = "disable";
  process.env.AUTH_TEST_CAPTCHA = "true";
  process.env.APP_ORIGIN = "http://localhost:5173";
  process.env.TMDB_API_KEY = "fixture-de-aceptacion";
  delete process.env.MONGODB_URI;
  // Solo los servicios externos se simulan. HTTP, Argon2 y PostgreSQL son reales.
  const originalFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (input, options) => {
    const url = String(input);
    if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") return Promise.resolve(Response.json({ success: true }));
    if (url.startsWith("https://api.themoviedb.org/3/movie/")) {
      return Promise.resolve(Response.json({ id: 550, title: "Título de aceptación", release_date: "1999-10-15", genres: [], vote_average: 8 }));
    }
    if (url.startsWith("https://api.themoviedb.org/3/tv/1399")) {
      const path = new URL(url).pathname;
      if (path === "/3/tv/1399") return Promise.resolve(Response.json({ id: 1399, name: "Serie de aceptación", genres: [] }));
      if (path === "/3/tv/1399/season/1") return Promise.resolve(Response.json({ id: 3624, name: "Temporada 1", season_number: 1 }));
      const episode = Number(path.split("/").pop());
      if ([1, 2].includes(episode)) return Promise.resolve(Response.json({ id: 63055 + episode, name: "Episodio " + episode, season_number: 1, episode_number: episode }));
      return Promise.resolve(Response.json({}, { status: 404 }));
    }
    if (url.startsWith("https://api.themoviedb.org/3/")) return Promise.resolve(Response.json({}, { status: 404 }));
    return originalFetch(input, options);
  });
  const { default: app } = await import("./app.js");
  const { getPostgres, closeDatabases } = await import("./databases.js");
  const suffix = randomBytes(5).toString("hex");
  const password = randomBytes(24).toString("base64url");
  const a = { username: "test_a_" + suffix, displayName: "Prueba Alicia " + suffix, email: "a_" + suffix + "@example.test", password, captchaToken: "test-token" };
  const b = { username: "test_b_" + suffix, displayName: "Prueba Bruno " + suffix, email: "b_" + suffix + "@example.test", password, captchaToken: "test-token" };
  const created = [];
  let server, base, cookieA, cookieB, userA, userB;
  const start = async () => { server = app.listen(0, "127.0.0.1"); await once(server, "listening"); base = "http://127.0.0.1:" + server.address().port; };
  const stop = async () => { if (server) { await new Promise(resolve => { server.close(resolve); server.closeIdleConnections(); }); server = null; } };
  const request = async (path, { body, cookie, origin = process.env.APP_ORIGIN } = {}) => {
    const response = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, data: await response.json(), headers: response.headers };
  };
  const profile = (name, cookie) => request("/api/users/profile?username=" + name, { cookie });
  const follow = (enabled, extra = {}) => request("/api/users/follow", { cookie: cookieA, body: { username: b.username, enabled, userId: userA.id, ...extra } });
  try {
    await start();
    await t.test("registra dos cuentas y rechaza correo duplicado sin distinguir mayúsculas", async () => {
      for (const person of [a, b]) {
        const result = await request("/api/auth/register", { body: person });
        assert.equal(result.status, 200);
        created.push(person.username);
      }
      const result = await request("/api/auth/register", { body: { ...a, username: "duplicate_" + suffix, email: a.email.toUpperCase() } });
      assert.equal(result.status, 409);
      const { rows } = await getPostgres().query("SELECT password_hash FROM cinepollis.users WHERE username=$1", [a.username]);
      assert.match(rows[0].password_hash, /^\$argon2id\$/);
      assert.notEqual(rows[0].password_hash, password);
    });
    await t.test("rechaza contraseña incorrecta y mantiene sesiones independientes", async () => {
      assert.equal((await request("/api/auth/login", { body: { ...a, password: "incorrecta-de-prueba" } })).status, 401);
      const first = await request("/api/auth/login", { body: a });
      const second = await request("/api/auth/login", { body: b });
      assert.equal(first.status, 200); assert.equal(second.status, 200);
      userA = first.data.user; userB = second.data.user;
      cookieA = first.headers.get("set-cookie").split(";")[0];
      cookieB = second.headers.get("set-cookie").split(";")[0];
      assert.match(first.headers.get("set-cookie"), /HttpOnly; SameSite=Strict/);
      assert.notEqual(userA.id, userB.id);
      assert.equal((await request("/api/auth/me", { cookie: cookieA })).data.user.id, userA.id);
      assert.equal((await request("/api/auth/me", { cookie: cookieB })).data.user.id, userB.id);
      assert.equal((await request("/api/auth/login", { body: a })).status, 409);
    });
    await t.test("busca por nombre y @usuario y no publica credenciales", async () => {
      for (const q of ["Alicia " + suffix, "@" + a.username.toUpperCase()]) {
        const result = await request("/api/users/search?q=" + encodeURIComponent(q));
        assert.equal(result.status, 200);
        assert.equal(result.data.users[0].username, a.username);
        assert.deepEqual(Object.keys(result.data.users[0]).sort(), ["id", "username", "display_name", "avatar_url", "bio"].sort());
      }
      for (const q of ["%", "_", "' OR 1=1 --"]) {
        assert.deepEqual((await request("/api/users/search?q=" + encodeURIComponent(q))).data.users, []);
      }
    });
    await t.test("protege identidad, origen y seguimiento propio", async () => {
      assert.equal((await request("/api/users/follow", { body: { username: b.username, enabled: true } })).status, 401);
      assert.equal((await follow(true, { userId: userB.id })).status, 409);
      assert.equal((await follow(true, { username: a.username })).status, 400);
      assert.equal((await follow("true")).status, 400);
      assert.equal((await request("/api/users/follow", { cookie: cookieA, origin: "https://no-permitido.invalid", body: { username: b.username, userId: userA.id, enabled: true } })).status, 403);
    });
    await t.test("seguir es idempotente y actualiza ambos contadores y listas", async () => {
      const results = await Promise.all([follow(true), follow(true)]);
      assert.ok(results.every(result => result.status === 200));
      assert.equal((await profile(b.username, cookieA)).data.followers, 1);
      assert.equal((await profile(a.username, cookieA)).data.following, 1);
      assert.equal((await request("/api/users/followers?username=" + b.username)).data.users[0].id, userA.id);
      assert.equal((await request("/api/users/following?username=" + a.username)).data.users[0].id, userB.id);
    });
    await t.test("listas y calificaciones pertenecen a la sesión autenticada", async () => {
      const title = { kind: "movie", id: 550 };
      assert.equal((await request("/api/account/list", { cookie: cookieA, body: { userId: userB.id, list: "favoritos", enabled: true, title } })).status, 409);
      for (const list of ["favoritos", "quiero-ver"]) {
        assert.equal((await request("/api/account/list", { cookie: cookieB, body: { userId: userB.id, list, enabled: true, title } })).status, 200);
      }
      assert.equal((await request("/api/account/rating", { cookie: cookieB, body: { userId: userB.id, title, score: 4.5, review: "Crítica de aceptación", spoiler: true } })).status, 200);
      const own = await request("/api/account/entries", { cookie: cookieB });
      assert.equal(own.data.entries[0].favorite, true);
      assert.equal(own.data.entries[0].score, 4.5);
      assert.deepEqual((await request("/api/account/entries", { cookie: cookieA })).data.entries, []);
      const other = await profile(b.username, cookieA);
      assert.equal(other.data.entries[0].score, 4.5);
      assert.equal(Object.hasOwn(other.data.entries[0], "favorite"), false);
      assert.equal(Object.hasOwn(other.data.entries[0], "watchlist"), false);
    });
    await t.test("historial privado se omite del JSON ajeno y permanece accesible al dueño", async () => {
      const privateResult = await request("/api/account/privacy", { cookie: cookieB, body: { userId: userB.id, publicHistory: false } });
      assert.equal(privateResult.status, 200);
      assert.equal(privateResult.data.profile.public_history, false);
      for (const cookie of [cookieA, undefined]) {
        const result = await profile(b.username, cookie);
        assert.equal(result.data.publicHistory, false);
        assert.equal(Object.hasOwn(result.data, "entries"), false);
        assert.equal(Object.hasOwn(result.data, "stats"), false);
        assert.equal(result.headers.get("cache-control"), "no-store");
        assert.equal(result.data.followers, 1);
      }
      const owner = await profile(b.username, cookieB);
      assert.equal(owner.data.isOwner, true);
      assert.equal(owner.data.entries.length, 1);
      const { rows } = await getPostgres().query("SELECT count(*)::integer AS total FROM cinepollis.activity_outbox o JOIN cinepollis.entries e ON e.id=o.entry_id WHERE e.user_id=$1", [userB.id]);
      assert.ok(rows[0].total >= 4, "El cambio de privacidad genera un evento de proyección.");
      assert.equal((await request("/api/account/privacy", { cookie: cookieA, body: { userId: userB.id, publicHistory: true } })).status, 409);
      assert.equal((await request("/api/account/privacy", { cookie: cookieB, body: { userId: userB.id, publicHistory: "false" } })).status, 400);
    });
    await t.test("sesión, seguimiento, listas y privacidad sobreviven al reinicio HTTP y del pool", async () => {
      await stop(); await closeDatabases(); await start();
      assert.equal((await request("/api/auth/me", { cookie: cookieA })).data.user.id, userA.id);
      const result = await profile(b.username, cookieA);
      assert.equal(result.data.isFollowing, true);
      assert.equal(result.data.publicHistory, false);
      assert.equal(Object.hasOwn(result.data, "entries"), false);
      const owner = await request("/api/account/entries", { cookie: cookieB });
      assert.equal(owner.data.entries[0].score, 4.5);
      assert.equal(owner.data.entries[0].favorite, true);
    });
    await t.test("dejar de seguir y volver a publicar actualiza la base", async () => {
      assert.equal((await follow(false)).status, 200);
      assert.equal((await follow(false)).status, 200);
      assert.equal((await profile(b.username, cookieA)).data.followers, 0);
      assert.equal((await profile(a.username, cookieA)).data.following, 0);
      assert.deepEqual((await request("/api/users/followers?username=" + b.username)).data.users, []);
      assert.equal((await request("/api/account/privacy", { cookie: cookieB, body: { userId: userB.id, publicHistory: true } })).status, 200);
      assert.equal((await profile(b.username, cookieA)).data.entries[0].score, 4.5);
    });
    await t.test("cerrar sesión revoca la cookie y conserva la otra cuenta", async () => {
      assert.equal((await request("/api/auth/logout", { cookie: cookieA, body: {} })).status, 200);
      assert.equal((await request("/api/auth/me", { cookie: cookieA })).data.user, null);
      assert.equal((await request("/api/account/entries", { cookie: cookieA })).status, 401);
      assert.equal((await request("/api/auth/me", { cookie: cookieB })).data.user.id, userB.id);
      assert.equal((await request("/api/users/follow", { cookie: cookieA, body: { userId: userA.id, username: b.username, enabled: true } })).status, 401);
    });

    const season = { kind: "season", id: 3624, seriesId: 1399, season: 1 };
    const episode = number => ({ kind: "episode", id: 63055 + number, seriesId: 1399, season: 1, episode: number });
    const rate = (title, score, extra = {}) => request("/api/account/rating", {
      cookie: cookieB, body: { userId: userB.id, title, score, review: "", spoiler: false, ...extra },
    });
    const summary = data => data.seasonScores.find(row => row.seriesId === 1399 && row.season === 1);
    const checkScore = async (result, score, ratedEpisodes, generalScore) => {
      assert.equal(result.status, 200, JSON.stringify(result.data));
      assert.deepEqual(summary(result.data), { seriesId: 1399, season: 1, score, ratedEpisodes, generalScore,
        source: ratedEpisodes ? "episodes" : "season" });
      const { rows: [sql] } = await getPostgres().query(
        "SELECT * FROM cinepollis.season_scores WHERE user_id=$1 AND series_tmdb_id=1399 AND season_number=1", [userB.id]);
      assert.equal(Number(sql.score), score);
      assert.equal(Number(sql.rated_episodes), ratedEpisodes);
      assert.equal(Number(sql.general_score), generalScore);
      const { rows: [series] } = await getPostgres().query(
        "SELECT * FROM cinepollis.series_scores WHERE user_id=$1 AND series_tmdb_id=1399", [userB.id]);
      assert.equal(Number(series.score), result.data.seriesScores[0].score);
      assert.equal(Number(series.rated_episodes), ratedEpisodes);
    };
    await t.test("guarda la temporada sin inventar episodios vistos y conserva la nota tras reiniciar", async () => {
      const result = await rate(season, 3.5);
      await checkScore(result, 3.5, 0, 3.5);
      assert.equal(result.data.profile.season_ratings_enabled, true);
      assert.equal(Number(result.data.profile.episodes_watched), 0);
      assert.equal(Number(result.data.profile.average_score), 4); // Película 4.5 y temporada 3.5.
      await stop(); await closeDatabases(); await start();
      await checkScore(await request("/api/account/entries", { cookie: cookieB }), 3.5, 0, 3.5);
      const { rows: [event] } = await getPostgres().query(
        "SELECT payload->'title' AS title FROM cinepollis.activity_outbox WHERE payload->>'userId'=$1 AND payload->'title'->>'kind'='season' ORDER BY version DESC LIMIT 1", [userB.id]);
      assert.equal(event.title.tmdbId, 3624);
      assert.equal(event.title.seriesTmdbId, 1399);
      assert.equal(event.title.seasonNumber, 1);
      assert.equal(event.title.episodeNumber, null);
    });
    await t.test("los episodios recalculan temporada y perfil sin contar dos veces la nota general", async () => {
      const first = await rate(episode(1), 5);
      await checkScore(first, 5, 1, 3.5);
      assert.equal(Number(first.data.profile.episodes_watched), 1);
      assert.equal(Number(first.data.profile.average_score), 4.75); // Película y episodio, excluye respaldo.
      await checkScore(await rate(episode(2), 3), 4, 2, 3.5);
      await checkScore(await rate(episode(2), 4), 4.5, 2, 3.5);
      await checkScore(await rate(season, 1), 4.5, 2, 1);
      const { rows: [stats] } = await getPostgres().query("SELECT ratings_count FROM cinepollis.profile_stats WHERE user_id=$1", [userB.id]);
      assert.equal(Number(stats.ratings_count), 3);
      const publicProfile = await profile(b.username);
      assert.equal(summary(publicProfile.data).score, 4.5);
    });
    await t.test("los promedios también se omiten al volver privado el historial", async () => {
      assert.equal((await request("/api/account/privacy", { cookie: cookieB,
        body: { userId: userB.id, publicHistory: false } })).status, 200);
      for (const cookie of [cookieA, undefined]) {
        const result = await profile(b.username, cookie);
        for (const field of ["entries", "stats", "seasonScores", "seriesScores"]) {
          assert.equal(Object.hasOwn(result.data, field), false, field);
        }
      }
      const owner = await profile(b.username, cookieB);
      assert.equal(summary(owner.data).score, 4.5);
      const privateEntries = await request("/api/account/entries", { cookie: cookieB });
      await checkScore(privateEntries, 4.5, 2, 1);
      assert.equal((await request("/api/account/privacy", { cookie: cookieB,
        body: { userId: userB.id, publicHistory: true } })).status, 200);
    });
    await t.test("borrar episodios recupera la nota general y cero sigue siendo una nota", async () => {
      await checkScore(await rate(episode(2), undefined, { remove: true }), 5, 1, 1);
      await checkScore(await rate(episode(1), undefined, { remove: true }), 1, 0, 1);
      await checkScore(await rate(episode(1), 0), 0, 1, 1);
      const withoutGeneral = await rate(season, undefined, { remove: true });
      assert.equal(withoutGeneral.status, 200);
      assert.deepEqual(summary(withoutGeneral.data), { seriesId: 1399, season: 1,
        score: 0, ratedEpisodes: 1, generalScore: null, source: "episodes" });
      assert.equal(Number(withoutGeneral.data.profile.episodes_watched), 2);
      const empty = await rate(episode(1), undefined, { remove: true });
      assert.equal(empty.status, 200);
      assert.equal(summary(empty.data), undefined);
      assert.equal(empty.data.entries.filter(row => row.item.media_type === "episode").length, 2);
      const { rows } = await getPostgres().query("SELECT * FROM cinepollis.season_scores WHERE user_id=$1", [userB.id]);
      assert.equal(rows.length, 0);
      assert.equal(Number(empty.data.profile.average_score), 4.5);
    });
    await t.test("la nueva opción conserva validación de identidad, escala, sesión y listas", async () => {
      for (const title of [{ ...season, id: 999 }, { ...season, seriesId: 999 }, { ...season, season: -1 }]) {
        assert.ok([400, 404].includes((await rate(title, 3)).status));
      }
      for (const score of [-0.5, 5.5, 3.2, "4"]) assert.equal((await rate(season, score)).status, 400);
      assert.equal((await request("/api/account/rating", { body: { userId: userB.id, title: season, score: 3 } })).status, 401);
      assert.equal((await request("/api/account/rating", { cookie: cookieB,
        body: { userId: userA.id, title: season, score: 3, review: "", spoiler: false } })).status, 409);
      assert.equal((await request("/api/account/list", { cookie: cookieB,
        body: { userId: userB.id, title: season, list: "favoritos", enabled: true } })).status, 400);
      const pg = getPostgres();
      await assert.rejects(pg.query("INSERT INTO cinepollis.titles(kind,tmdb_id,title) VALUES('season',999999,'Sin padre')"),
        error => error.code === "23514");
      await assert.rejects(pg.query("INSERT INTO cinepollis.titles(kind,tmdb_id,title,series_tmdb_id,season_number) VALUES('season',999999,'Duplicada',1399,1)"),
        error => error.code === "23505");
    });
  } finally {
    await stop();
    await getPostgres().query("DELETE FROM cinepollis.users WHERE username=ANY($1::text[])", [created]);
    await closeDatabases();
  }
});
