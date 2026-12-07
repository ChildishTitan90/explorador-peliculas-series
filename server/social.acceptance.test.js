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
  // Solo los servicios externos se simulan. HTTP, Argon2 y PostgreSQL son reales.
  const originalFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (input, options) => {
    const url = String(input);
    if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") return Promise.resolve(Response.json({ success: true }));
    if (url.startsWith("https://api.themoviedb.org/3/movie/")) {
      return Promise.resolve(Response.json({ id: Number(new URL(url).pathname.split("/").pop()), title: "Título de aceptación", release_date: "1999-10-15", genres: [], vote_average: 8 }));
    }
    if (url.startsWith("https://api.themoviedb.org/3/tv/999123")) return Promise.resolve(Response.json({ id:999123,name:"Serie de planes",genres:[] }));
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
    await t.test("planes compartidos respetan invitación, votos, concurrencia y confirmación de ambos", async () => {
      const pg = getPostgres();
      const { rows: [title] } = await pg.query(
        "INSERT INTO cinepollis.titles(kind,tmdb_id,title) VALUES('tv',999123,'Serie de planes') ON CONFLICT(kind,tmdb_id) DO UPDATE SET title=excluded.title RETURNING id",
      );
      await pg.query("INSERT INTO cinepollis.entries(user_id,title_id,watchlist) VALUES($1,$3,true),($2,$3,true) ON CONFLICT(user_id,title_id) DO UPDATE SET watchlist=true,watched_at=NULL", [userA.id,userB.id,title.id]);
      await pg.query("UPDATE cinepollis.users SET public_history=false WHERE id=$1", [userB.id]);
      const publicProfile = await request("/api/users/profile?username=" + b.username, { cookie:cookieA });
      assert.equal(publicProfile.data.watchlist.some(item => item.id === 999123), true);
      assert.equal(Object.hasOwn(publicProfile.data, "entries"), false);
      await pg.query("UPDATE cinepollis.users SET public_history=true WHERE id=$1", [userB.id]);
      assert.equal((await request("/api/plans/list")).status, 401);
      assert.equal((await request("/api/plans/invite", { cookie:cookieA,body:{userId:userB.id,username:b.username,kind:"tv"} })).status, 409);
      assert.equal((await request("/api/plans/invite", { cookie:cookieA,origin:"https://no-permitido.invalid",body:{userId:userA.id,username:b.username,kind:"tv"} })).status, 403);
      const candidates = await request("/api/plans/candidates?username=" + b.username + "&kind=tv", { cookie: cookieA });
      assert.equal(candidates.status, 200);
      assert.equal(candidates.data.titles.some(item => item.id === 999123), true);
      const invite = await request("/api/plans/invite", { cookie: cookieA, body: { userId:userA.id,username:b.username,kind:"tv" } });
      assert.equal(invite.status, 200);
      const id = invite.data.plan.id;
      assert.equal(invite.data.plan.state, "invited");
      assert.equal((await request("/api/plans/invite", { cookie:cookieB,body:{userId:userB.id,username:a.username,kind:"tv"} })).status, 409);
      assert.equal((await request("/api/plans/respond", { cookie:cookieA,body:{userId:userA.id,planId:id,accept:true} })).status, 409);
      const accepted = await request("/api/plans/respond", { cookie:cookieB,body:{userId:userB.id,planId:id,accept:true} });
      assert.equal(accepted.data.plan.state, "vote");
      const titleId = accepted.data.plan.titleId;
      const votes = await Promise.all([
        request("/api/plans/vote", { cookie:cookieA,body:{userId:userA.id,planId:id,titleId,accept:true} }),
        request("/api/plans/vote", { cookie:cookieB,body:{userId:userB.id,planId:id,titleId,accept:true} }),
      ]);
      assert.deepEqual(votes.map(v=>v.status),[200,200]);
      let result = await request("/api/plans/list", { cookie:cookieA });
      assert.equal(result.data.plans.find(p=>p.id===id).state,"agreed");
      assert.equal((await request("/api/plans/seen", { cookie:cookieA,body:{userId:userA.id,planId:id} })).data.plan.state,"agreed");
      const undoPending = await request("/api/account/list", { cookie:cookieA,body:{userId:userA.id,list:"ya-vi",enabled:false,title:{kind:"tv",id:999123}} });
      assert.equal(undoPending.status,200);
      const resetPlan = (await request("/api/plans/list", { cookie:cookieA })).data.plans.find(plan => plan.id === id);
      assert.equal(resetPlan.senderSeen,null);
      assert.equal((await request("/api/plans/seen", { cookie:cookieA,body:{userId:userA.id,planId:id} })).status,200);
      result = await request("/api/plans/seen", { cookie:cookieB,body:{userId:userB.id,planId:id} });
      assert.equal(result.data.plan.state,"complete");
      const rows=await pg.query("SELECT count(*)::int AS total FROM cinepollis.entries WHERE title_id=$1 AND user_id IN($2,$3) AND watched_at IS NOT NULL AND NOT watchlist", [title.id,userA.id,userB.id]);
      assert.equal(rows.rows[0].total,2);
      const account = await request("/api/account/entries", { cookie:cookieA });
      const shared = account.data.entries.find(entry => entry.item.id === 999123);
      assert.equal(shared.sharedWith[0].username,b.username);
      const publicShared = await request("/api/users/profile?username=" + a.username, { cookie:cookieB });
      assert.equal(publicShared.data.entries.find(entry => entry.item.id === 999123).sharedWith[0].username, b.username);
      const remove = await request("/api/account/list", { cookie:cookieA, body:{userId:userA.id,list:"ya-vi",enabled:false,title:{kind:"tv",id:999123}} });
      assert.equal(remove.status,409);
      assert.equal((await request("/api/plans/seen", { cookie:cookieA,body:{userId:userA.id,planId:id} })).status,409);
      await pg.query("DELETE FROM cinepollis.entries WHERE title_id=$1 AND user_id IN($2,$3)", [title.id,userA.id,userB.id]);
    });
    await t.test("rechazos cambian la propuesta y confirmar película registra ambas vistas", async () => {
      const pg = getPostgres();
      const { rows: titles } = await pg.query(
        "INSERT INTO cinepollis.titles(kind,tmdb_id,title) VALUES('movie',999124,'Película planes A'),('movie',999125,'Película planes B') ON CONFLICT(kind,tmdb_id) DO UPDATE SET title=excluded.title RETURNING id",
      );
      for (const title of titles) await pg.query(
        "INSERT INTO cinepollis.entries(user_id,title_id,watchlist) VALUES($1,$3,true),($2,$3,true) ON CONFLICT(user_id,title_id) DO UPDATE SET watchlist=true,watched_at=NULL",
        [userA.id,userB.id,title.id],
      );
      const invite = await request("/api/plans/invite", { cookie:cookieA,body:{userId:userA.id,username:b.username,kind:"movie"} });
      assert.equal(invite.status,200);
      const id=invite.data.plan.id;
      const accepted=await request("/api/plans/respond", { cookie:cookieB,body:{userId:userB.id,planId:id,accept:true} });
      const first=accepted.data.plan.titleId;
      const rejected=await request("/api/plans/vote", { cookie:cookieA,body:{userId:userA.id,planId:id,titleId:first,accept:false} });
      assert.equal(rejected.data.plan.state,"vote");
      const second=rejected.data.plan.titleId;
      assert.notEqual(second,first);
      assert.equal((await request("/api/plans/vote", { cookie:cookieA,body:{userId:userA.id,planId:id,titleId:first,accept:false} })).status,409);
      await request("/api/plans/vote", { cookie:cookieA,body:{userId:userA.id,planId:id,titleId:second,accept:true} });
      const vote=await request("/api/plans/vote", { cookie:cookieB,body:{userId:userB.id,planId:id,titleId:second,accept:true} });
      assert.equal(vote.data.plan.state,"agreed");
      const aSeen=await request("/api/plans/seen", { cookie:cookieA,body:{userId:userA.id,planId:id} });
      assert.equal(aSeen.data.plan.state,"agreed");
      const viewsA=await pg.query("SELECT count(*)::int AS total FROM cinepollis.movie_views WHERE user_id=$1 AND title_id=$2", [userA.id,second]);
      assert.equal(viewsA.rows[0].total,1);
      const undoPending = await request("/api/account/list", { cookie:cookieA,body:{userId:userA.id,list:"ya-vi",enabled:false,title:{kind:"movie",id:Number(vote.data.plan.title.id)}} });
      assert.equal(undoPending.status,200);
      const resetPlan = (await request("/api/plans/list", { cookie:cookieA })).data.plans.find(plan => plan.id === id);
      assert.equal(resetPlan.senderSeen,null);
      assert.equal((await request("/api/plans/seen", { cookie:cookieA,body:{userId:userA.id,planId:id} })).status,200);
      const bSeen=await request("/api/plans/seen", { cookie:cookieB,body:{userId:userB.id,planId:id} });
      assert.equal(bSeen.data.plan.state,"complete");
      const remove = await request("/api/account/list", { cookie:cookieA, body:{userId:userA.id,list:"ya-vi",enabled:false,title:{kind:"movie",id:Number(vote.data.plan.title.id)}} });
      assert.equal(remove.status,409);
      const both=await pg.query("SELECT count(*)::int AS total FROM cinepollis.movie_views WHERE user_id IN($1,$2) AND title_id=$3", [userA.id,userB.id,second]);
      assert.equal(both.rows[0].total,2);
      await pg.query("DELETE FROM cinepollis.movie_views WHERE user_id IN($1,$2) AND title_id=ANY($3::bigint[])", [userA.id,userB.id,titles.map(t=>t.id)]);
      await pg.query("DELETE FROM cinepollis.entries WHERE user_id IN($1,$2) AND title_id=ANY($3::bigint[])", [userA.id,userB.id,titles.map(t=>t.id)]);
    });
    await t.test("volver a ver registra una vista por día y conserva el historial", async () => {
      const title = { kind: "movie", id: 999128 };
      const pg = getPostgres();
      const body = { userId: userA.id, title };
      assert.equal((await request("/api/account/rewatch", { cookie: cookieA, body })).status, 409);
      const added = await request("/api/account/list", { cookie: cookieA, body: { ...body, list: "ya-vi", enabled: true } });
      assert.equal(added.status, 200);
      assert.equal((await request("/api/account/rewatch", { cookie: cookieA, body })).status, 409);
      await pg.query("UPDATE cinepollis.movie_views SET day=cinepollis.today_mx()-1 WHERE user_id=$1 AND title_id=(SELECT id FROM cinepollis.titles WHERE kind='movie' AND tmdb_id=$2)", [userA.id, title.id]);
      const attempts = await Promise.all([request("/api/account/rewatch", { cookie: cookieA, body }), request("/api/account/rewatch", { cookie: cookieA, body })]);
      assert.deepEqual(attempts.map(r=>r.status).sort(), [200,409]);
      const result = await pg.query("SELECT count(*)::int AS total FROM cinepollis.movie_views WHERE user_id=$1 AND title_id=(SELECT id FROM cinepollis.titles WHERE kind='movie' AND tmdb_id=$2)", [userA.id,title.id]);
      assert.equal(result.rows[0].total,2);
      await pg.query("DELETE FROM cinepollis.movie_views WHERE user_id=$1 AND title_id=(SELECT id FROM cinepollis.titles WHERE kind='movie' AND tmdb_id=$2)",[userA.id,title.id]);
      await pg.query("DELETE FROM cinepollis.entries WHERE user_id=$1 AND title_id=(SELECT id FROM cinepollis.titles WHERE kind='movie' AND tmdb_id=$2)",[userA.id,title.id]);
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
    await t.test("críticas públicas filtran título, privacidad y conservan marca de spoiler", async () => {
      const url = "/api/users/reviews?kind=movie&id=550";
      const publicResult = await request(url);
      assert.equal(publicResult.status, 200);
      const review = publicResult.data.reviews.find(entry => entry.username === b.username);
      assert.equal(review.review, "Crítica de aceptación");
      assert.equal(review.spoiler, true);
      assert.equal((await request("/api/users/reviews?kind=movie&id=551")).data.reviews.length, 0);
      assert.equal((await request("/api/users/reviews?kind=invalid&id=550")).status, 400);
      await getPostgres().query("UPDATE cinepollis.users SET public_history=false WHERE id=$1", [userB.id]);
      assert.equal((await request(url)).data.reviews.some(entry => entry.username === b.username), false);
      await getPostgres().query("UPDATE cinepollis.users SET public_history=true WHERE id=$1", [userB.id]);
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
      const { rows } = await getPostgres().query("SELECT count(*)::integer AS total FROM cinepollis.public_activity WHERE user_id=$1", [userB.id]);
      assert.equal(rows[0].total, 0, "La actividad privada desaparece inmediatamente de PostgreSQL.");
      assert.equal((await request("/api/account/privacy", { cookie: cookieA, body: { userId: userB.id, publicHistory: true } })).status, 409);
      assert.equal((await request("/api/account/privacy", { cookie: cookieB, body: { userId: userB.id, publicHistory: "false" } })).status, 400);
    });
    await t.test("estadísticas respetan períodos y privacidad", async () => {
      const query = "/api/users/statistics?username=" + b.username;
      const own = await request(query + "&period=week", { cookie: cookieB });
      assert.equal(own.status, 200);
      assert.equal(own.data.total, 1);
      assert.equal(own.data.historyVisible, true);
      assert.equal(own.data.history.length, 1);
      assert.equal(own.data.buckets[0].count, 1);
      const visitor = await request(query + "&period=month", { cookie: cookieA });
      assert.equal(visitor.status, 200);
      assert.equal(visitor.data.total, 1);
      assert.equal(visitor.data.historyVisible, false);
      assert.deepEqual(visitor.data.history, []);
      assert.deepEqual(visitor.data.buckets, []);
      const old = await request(query + "&period=year&date=2020-06-10", { cookie: cookieB });
      assert.equal(old.status, 200);
      assert.equal(old.data.start, "2020-01-01");
      assert.equal(old.data.end, "2021-01-01");
      assert.equal(old.data.total, 0);
      assert.equal((await request(query + "&period=week&date=2024-02-30")).status, 400);
      assert.equal((await request(query + "&period=invalid")).status, 400);
      assert.equal((await request(query + "&period=year&date=0000-01-01")).status, 400);

      await getPostgres().query(`INSERT INTO cinepollis.movie_views(user_id,title_id,day)
        SELECT $1, t.id, day::date FROM cinepollis.titles t
        CROSS JOIN generate_series(date '2020-01-01', date '2020-02-29', interval '1 day') day
        WHERE t.kind='movie' AND t.tmdb_id=550`, [userB.id]);
      const leapMonth = await request(query + "&period=month&date=2020-02-15", { cookie: cookieB });
      assert.equal(leapMonth.data.start, "2020-02-01");
      assert.equal(leapMonth.data.end, "2020-03-01");
      assert.equal(leapMonth.data.total, 29);
      const spanningWeek = await request(query + "&period=week&date=2020-02-29", { cookie: cookieB });
      assert.equal(spanningWeek.data.start, "2020-02-24");
      assert.equal(spanningWeek.data.end, "2020-03-02");
      assert.equal(spanningWeek.data.total, 6);
      const newYearWeek = await request(query + "&period=week&date=2020-12-31", { cookie: cookieB });
      assert.equal(newYearWeek.data.start, "2020-12-28");
      assert.equal(newYearWeek.data.end, "2021-01-04");
      assert.equal(newYearWeek.data.total, 0);
      const oldYear = await request(query + "&period=year&date=2020-12-31", { cookie: cookieB });
      assert.equal(oldYear.data.total, 60);
      assert.equal(oldYear.data.rank, "Bronce");
      assert.ok(oldYear.data.badges.some(badge => badge.year === 2020 && badge.rank === "Bronce" && badge.views === 60));
      const nextYear = await request(query + "&period=year&date=2021-01-01", { cookie: cookieB });
      assert.equal(nextYear.data.total, 0);
      assert.equal(nextYear.data.rank, null);
      assert.ok(nextYear.data.badges.some(badge => badge.year === 2020 && badge.rank === "Bronce"));
      const publicSummary = await request(query + "&period=year&date=2020-12-31", { cookie: cookieA });
      assert.equal(publicSummary.data.total, 60);
      assert.equal(publicSummary.data.rank, "Bronce");
      assert.deepEqual(publicSummary.data.history, []);
      assert.deepEqual(publicSummary.data.buckets, []);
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
        "SELECT jsonb_build_object('tmdbId',t.tmdb_id,'seriesTmdbId',t.series_tmdb_id,'seasonNumber',t.season_number,'episodeNumber',t.episode_number) AS title FROM cinepollis.entries e JOIN cinepollis.titles t ON t.id=e.title_id WHERE e.user_id=$1 AND t.kind='season' LIMIT 1", [userB.id]);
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
    await t.test("la nota de la serie es independiente y cada episodio tiene sus propias críticas públicas", async () => {
      await checkScore(await rate(season, 3.5), 3.5, 0, 3.5);
      await checkScore(await rate(episode(1), 4, { review: "Crítica del episodio", spoiler: true }), 4, 1, 3.5);
      const series = { kind: "tv", id: 1399 };
      const saved = await rate(series, 5, { review: "Crítica de la serie" });
      await checkScore(saved, 4, 1, 3.5);
      const seriesEntry = saved.data.entries.find(row => row.item.media_type === "tv" && row.item.id === series.id);
      assert.equal(seriesEntry.score, 5);
      assert.equal(Number(saved.data.profile.episodes_watched), 2);
      const results = await request("/api/users/reviews?kind=tv&id=1399");
      assert.equal(results.status, 200);
      assert.ok(results.data.reviews.some(review => review.id === seriesEntry.id && review.kind === "tv"));
      const episodeUrl = "/api/users/reviews?kind=episode&id=" + episode(1).id;
      const episodeReviews = await request(episodeUrl);
      assert.equal(episodeReviews.status, 200);
      const reviews = episodeReviews.data.reviews.filter(review => review.username === b.username);
      assert.equal(reviews.length, 1);
      assert.equal(reviews[0].review, "Crítica del episodio");
      assert.equal(reviews[0].spoiler, true);
      assert.equal((await request("/api/users/reviews?kind=episode&id=" + episode(2).id)).data.reviews.length, 0);
      const removed = await rate(series, undefined, { remove: true });
      await checkScore(removed, 4, 1, 3.5);
      assert.equal(removed.data.entries.find(row => row.id === seriesEntry.id).score, null);
      assert.equal((await request("/api/users/reviews?kind=tv&id=1399")).data.reviews
        .some(review => review.id === seriesEntry.id), false);
    });
  } finally {
    await stop();
    await getPostgres().query("DELETE FROM cinepollis.users WHERE username=ANY($1::text[])", [created]);
    await closeDatabases();
  }
});
