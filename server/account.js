import { getPostgres } from "./databases.js";
import { currentUser, tokenDigest, readBody, originAllowed, fail, validateSession } from "./auth.js";
import { tmdbTitle } from "./tmdb.js";
import { syncActivity } from "./activity.js";
import { ratingSummaries } from "../src/domain/ratingSummary.js";

export async function accountEntries(client, userId) {
  const { rows } = await client.query(
    `SELECT e.id,e.favorite,e.watchlist,e.watched_at,e.score,e.review,e.spoiler,
       e.first_rated_at,t.kind,t.tmdb_id,t.title,t.poster_path,t.backdrop_path,
       t.series_tmdb_id,t.season_number,t.episode_number,t.presentation,
       coalesce((SELECT jsonb_agg(jsonb_build_object('username',friend.username,'displayName',friend.display_name) ORDER BY p.updated_at DESC)
         FROM cinepollis.shared_plans p
         JOIN cinepollis.users friend ON friend.id=CASE WHEN p.sender=e.user_id THEN p.recipient ELSE p.sender END
         WHERE p.title_id=e.title_id AND e.user_id IN(p.sender,p.recipient) AND p.state='complete'), '[]'::jsonb) AS shared_with
     FROM cinepollis.entries e JOIN cinepollis.titles t ON t.id=e.title_id
     WHERE e.user_id=$1 ORDER BY e.updated_at DESC,e.id`, [userId],
  );
  return rows.map((row) => ({
    id: row.id, favorite: row.favorite, watchlist: row.watchlist,
    watchedAt: row.watched_at, score: row.score === null ? null : Number(row.score),
    review: row.review, spoiler: row.spoiler, date: row.first_rated_at, sharedWith: row.shared_with,
    item: { ...row.presentation, id: Number(row.tmdb_id), media_type: row.kind,
      title: row.title, poster_path: row.poster_path, backdrop_path: row.backdrop_path,
      seriesId: row.series_tmdb_id === null ? null : Number(row.series_tmdb_id),
      season: row.season_number, episode: row.episode_number },
  }));
}

async function storeTitle(client, title) {
  const result = await client.query(
    `INSERT INTO cinepollis.titles(kind,tmdb_id,title,poster_path,backdrop_path,
       series_tmdb_id,season_number,episode_number,presentation)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT(kind,tmdb_id) DO UPDATE SET title=excluded.title,
       poster_path=excluded.poster_path,backdrop_path=excluded.backdrop_path,presentation=excluded.presentation
     RETURNING id`,
    [title.kind, title.id, title.title, title.poster, title.backdrop,
      title.seriesId, title.season, title.episode, title.presentation],
  );
  return result.rows[0].id;
}

async function markUnwatched(client, userId, titleId, kind) {
  const plans = await client.query(
    `SELECT id,state FROM cinepollis.shared_plans
     WHERE title_id=$1 AND state IN ('agreed','complete')
       AND ((sender=$2 AND sender_seen IS NOT NULL) OR (recipient=$2 AND recipient_seen IS NOT NULL))
     ORDER BY id FOR UPDATE`,
    [titleId, userId],
  );
  if (plans.rows.some(plan => plan.state === "complete")) {
    fail(409, "Este título forma parte de un plan compartido completado.");
  }
  for (const plan of plans.rows) {
    if (kind === "movie") {
      await client.query("SELECT cinepollis.undo_movie_today($1,$2,$3)", [userId,titleId,plan.id]);
    } else {
      await client.query(
        `UPDATE cinepollis.shared_plans SET
         sender_seen=CASE WHEN sender=$2 THEN NULL ELSE sender_seen END,
         recipient_seen=CASE WHEN recipient=$2 THEN NULL ELSE recipient_seen END,
         updated_at=now() WHERE id=$1`,
        [plan.id,userId],
      );
    }
  }
  if (kind === "movie") {
    const rated = await client.query(
      "SELECT score FROM cinepollis.entries WHERE user_id=$1 AND title_id=$2", [userId, titleId],
    );
    if (rated.rows[0]?.score !== null && rated.rows[0]?.score !== undefined) {
      fail(409, "Elimina primero tu calificación para quitar el estado de vista.");
    }
    await client.query("SELECT cinepollis.undo_movie_today($1,$2)", [userId, titleId]);
    const remaining = await client.query(
      "SELECT watched_at FROM cinepollis.entries WHERE user_id=$1 AND title_id=$2", [userId, titleId],
    );
    if (remaining.rows[0]?.watched_at) {
      fail(409, "Este título tiene un historial de vistas anterior o compartido que debes conservar.");
    }
  } else {
    await client.query(
      "UPDATE cinepollis.entries SET watched_at=NULL WHERE user_id=$1 AND title_id=$2", [userId, titleId],
    );
  }
}

async function changeList(client, userId, title, titleId, body) {
  const columns = { favoritos: "favorite", "quiero-ver": "watchlist", "ya-vi": "watched_at" };
  if (!Object.hasOwn(columns, body.list) || typeof body.enabled !== "boolean" || !["movie", "tv"].includes(title.kind)) {
    fail(400, "La lista o su valor no son válidos.");
  }
  await client.query(
    "INSERT INTO cinepollis.entries(user_id,title_id) VALUES($1,$2) ON CONFLICT(user_id,title_id) DO NOTHING",
    [userId, titleId],
  );
  const previous = await client.query(
    "SELECT watched_at FROM cinepollis.entries WHERE user_id=$1 AND title_id=$2", [userId, titleId],
  );
  if (body.list === "ya-vi") {
    if (body.enabled && !previous.rows[0].watched_at) {
      if (title.kind === "movie") {
        await client.query("SELECT cinepollis.record_movie($1,$2)", [userId, titleId]);
      } else {
        await client.query(
          "UPDATE cinepollis.entries SET watched_at=clock_timestamp(),watchlist=false WHERE user_id=$1 AND title_id=$2",
          [userId, titleId],
        );
      }
    } else if (!body.enabled && previous.rows[0].watched_at) {
      await markUnwatched(client, userId, titleId, title.kind);
    }
    return;
  }
  if (body.list === "quiero-ver" && body.enabled && previous.rows[0].watched_at) {
    await markUnwatched(client, userId, titleId, title.kind);
  }
  // The column comes only from the fixed mapping above. Values stay parameterized.
  await client.query(
    "UPDATE cinepollis.entries SET " + columns[body.list] + "=$3 WHERE user_id=$1 AND title_id=$2",
    [userId, titleId, body.enabled],
  );
}

async function changeRating(client, userId, titleId, body) {
  if (body.remove === true) {
    await client.query(
      "UPDATE cinepollis.entries SET score=NULL WHERE user_id=$1 AND title_id=$2", [userId, titleId],
    );
    return;
  }
  if (typeof body.score !== "number" || !Number.isFinite(body.score)
    || body.score < 0 || body.score > 5 || !Number.isInteger(body.score * 2)
    || typeof body.review !== "string" || [...body.review].length > 4000 || typeof body.spoiler !== "boolean") {
    fail(400, "Usa una nota de 0 a 5 en pasos de media estrella y una crítica de hasta 4000 caracteres.");
  }
  await client.query(
    `INSERT INTO cinepollis.entries(user_id,title_id,score,review,spoiler) VALUES($1,$2,$3,$4,$5)
     ON CONFLICT(user_id,title_id) DO UPDATE SET score=excluded.score,review=excluded.review,spoiler=excluded.spoiler`,
    [userId, titleId, body.score, body.review.trim(), Boolean(body.review.trim() && body.spoiler)],
  );
}

export default async function account(request, response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  const action = new URL(request.url, "http://localhost").pathname.split("/").pop();
  let client;
  try {
    const user = await currentUser(request);
    if (!user) fail(401, "Inicia sesión para guardar tus historias.");
    const reading = request.method === "GET" && action === "entries";
    const writing = request.method === "POST" && ["list", "rating", "privacy", "rewatch"].includes(action);
    if (!reading && !writing) fail(405, "Método o ruta no admitidos.");
    if (writing && !originAllowed(request)) fail(403, "Origen de solicitud no permitido.");
    const body = writing ? await readBody(request) : null;
    if (writing && body.userId !== user.id) fail(409, "La cuenta cambió. Recarga tus datos antes de guardar.");
    if (action === "list" && body?.title?.kind === "season") fail(400, "Las listas admiten películas y series completas.");
    const title = writing && action !== "privacy" ? await tmdbTitle(body.title) : null;
    client = await getPostgres().connect();
    await client.query("BEGIN");
    await validateSession(client, request, user.id);
    if (title?.kind === "season") {
      const { rows: [feature] } = await client.query("SELECT to_regclass('cinepollis.unique_season_position') IS NOT NULL AS enabled");
      if (!feature.enabled) fail(503, "La calificación de temporadas todavía no está habilitada.");
    }
    if (writing) {
      if (action === "privacy") {
        if (typeof body.publicHistory !== "boolean") fail(400, "La privacidad debe ser pública o privada.");
        await client.query("UPDATE cinepollis.users SET public_history=$2 WHERE id=$1", [user.id, body.publicHistory]);
      } else {
        const titleId = await storeTitle(client, title);
        if (action === "list") await changeList(client, user.id, title, titleId, body);
        else if (action === "rewatch") {
          if (title.kind !== "movie") fail(400, "Solo puedes registrar nuevas vistas de películas.");
          await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text||':'||$2::text,0))", [user.id, titleId]);
          const { rows: [existing] } = await client.query("SELECT EXISTS(SELECT 1 FROM cinepollis.entries WHERE user_id=$1 AND title_id=$2 AND watched_at IS NOT NULL) AS watched, EXISTS(SELECT 1 FROM cinepollis.movie_views WHERE user_id=$1 AND title_id=$2 AND day=cinepollis.today_mx()) AS today", [user.id, titleId]);
          if (!existing.watched) fail(409, "Marca primero la película como vista.");
          if (existing.today) fail(409, "Ya registraste esta película hoy.");
          await client.query("SELECT cinepollis.record_movie($1,$2)", [user.id, titleId]);
        } else await changeRating(client, user.id, titleId, body);
      }
      await client.query(
        "UPDATE cinepollis.login_sessions SET last_seen_at=clock_timestamp() WHERE token_hash=$1",
        [tokenDigest(request)],
      );
    }
    const result = await accountEntries(client, user.id);
    const { rows: [profile] } = await client.query(
      `SELECT u.bio,u.avatar_url,u.public_history,
       to_regclass('cinepollis.unique_season_position') IS NOT NULL AS season_ratings_enabled,s.followers,s.following,s.movies_watched,s.episodes_watched,s.average_score
       FROM cinepollis.users u JOIN cinepollis.profile_stats s ON s.user_id=u.id WHERE u.id=$1`, [user.id],
    );
    await client.query("COMMIT");
    client.release();
    client = undefined;
    if (writing) await syncActivity().catch(() => {
      console.error("Actividad pendiente de sincronizar; se reintentará al consultar la comunidad.");
    });
    response.statusCode = 200;
    response.end(JSON.stringify({ userId: user.id, entries: result, profile, ...ratingSummaries(result) }));
  } catch (error) {
    await client?.query("ROLLBACK").catch(() => {});
    const seriesRatingsUnavailable = error.code === "P0001"
      && error.message === "Las series se califican a través de sus episodios";
    response.statusCode = error.status || 503;
    const message = seriesRatingsUnavailable ? "La calificación general de series todavía no está habilitada."
      : error.status ? error.message : "No pudimos guardar o cargar tus datos. Intenta nuevamente.";
    response.end(JSON.stringify({ error: message }));
  } finally { client?.release(); }
}
