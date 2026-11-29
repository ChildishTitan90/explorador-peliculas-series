import { getPostgres } from "./databases.js";
import { currentUser, readBody, originAllowed, fail, validateSession, tokenDigest } from "./auth.js";
import { accountEntries } from "./account.js";
import { ratingSummaries } from "../src/domain/ratingSummary.js";

const registered = "u.email IS NOT NULL AND u.password_hash IS NOT NULL";
const publicColumns = "u.id,u.username,u.display_name,u.avatar_url,u.bio";

function username(value) {
  const name = typeof value === "string" ? value.trim().replace(/^@/, "").toLowerCase() : "";
  if (!/^[a-z0-9_]{3,24}$/.test(name)) fail(400, "El usuario solicitado no es válido.");
  return name;
}

async function profile(client, name, viewer) {
  const { rows: [row] } = await client.query(
    `SELECT ${publicColumns},u.public_history,s.followers,s.following,
       s.movies_watched,s.episodes_watched,s.average_score,
       EXISTS(SELECT 1 FROM cinepollis.follows f WHERE f.follower_id=$2 AND f.followed_id=u.id) AS is_following
     FROM cinepollis.users u JOIN cinepollis.profile_stats s ON s.user_id=u.id
     WHERE u.username=$1 AND ${registered}`, [name, viewer?.id || null],
  );
  if (!row) fail(404, "No encontramos esa cuenta.");
  const isOwner = row.id === viewer?.id;
  const result = {
    user: { id: row.id, username: row.username, display_name: row.display_name, avatar_url: row.avatar_url, bio: row.bio },
    publicHistory: row.public_history, isOwner, isFollowing: row.is_following,
    followers: Number(row.followers), following: Number(row.following),
  };
  if (row.public_history || isOwner) {
    result.stats = { movies_watched: Number(row.movies_watched), episodes_watched: Number(row.episodes_watched), average_score: row.average_score };
    // Las listas personales de favoritos y pendientes no se publican.
    result.entries = (await accountEntries(client, row.id))
      .filter(entry => entry.watchedAt || entry.score !== null)
      .map(({ id, watchedAt, score, review, spoiler, date, item }) => ({ id, watchedAt, score, review, spoiler, date, item }));
    Object.assign(result, ratingSummaries(result.entries));
  }
  return result;
}

async function search(client, value) {
  const query = (value || "").trim().replace(/^@/, "");
  if (query.length > 60) fail(400, "Busca con un máximo de 60 caracteres.");
  if (query.length < 2) return { users: [] };
  const { rows } = await client.query(
    `SELECT ${publicColumns} FROM cinepollis.users u
     WHERE ${registered} AND (strpos(lower(u.display_name),lower($1))>0 OR strpos(u.username,lower($1))>0)
     ORDER BY (u.username=lower($1)) DESC,lower(u.display_name),u.username LIMIT 20`, [query],
  );
  return { users: rows };
}

async function connections(client, name, action, offsetValue) {
  const offset = offsetValue === null ? 0 : Number(offsetValue);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000) fail(400, "La página solicitada no es válida.");
  const { rows: [owner] } = await client.query(
    `SELECT ${publicColumns} FROM cinepollis.users u WHERE u.username=$1 AND ${registered}`, [name],
  );
  if (!owner) fail(404, "No encontramos esa cuenta.");
  // Los nombres de columnas salen de estas dos opciones, nunca del texto recibido.
  const [ownerColumn, personColumn] = action === "followers" ? ["followed_id", "follower_id"] : ["follower_id", "followed_id"];
  const { rows } = await client.query(
    `SELECT ${publicColumns} FROM cinepollis.follows f JOIN cinepollis.users u ON u.id=f.${personColumn}
     WHERE f.${ownerColumn}=$1 AND ${registered} ORDER BY u.username LIMIT 21 OFFSET $2`, [owner.id, offset],
  );
  return { user: owner, users: rows.slice(0, 20), nextOffset: rows.length > 20 ? offset + 20 : null };
}

export default async function users(request, response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  const url = new URL(request.url, "http://localhost");
  const action = url.pathname.split("/").pop();
  let client;
  try {
    const writing = request.method === "POST" && action === "follow";
    const reading = request.method === "GET" && ["search", "profile", "followers", "following"].includes(action);
    if (!writing && !reading) fail(405, "Método o ruta no admitidos.");
    if (writing && !originAllowed(request)) fail(403, "Origen de solicitud no permitido.");
    const viewer = await currentUser(request);
    if (writing && !viewer) fail(401, "Inicia sesión para seguir a otras personas.");
    const body = writing ? await readBody(request) : null;
    if (writing && body.userId !== viewer.id) fail(409, "La cuenta cambió. Recarga tus datos antes de guardar.");
    if (writing && typeof body.enabled !== "boolean") fail(400, "Indica si quieres seguir o dejar de seguir.");
    const name = action === "search" ? null : username(writing ? body.username : url.searchParams.get("username"));
    client = await getPostgres().connect();
    await client.query(writing ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    let result;
    if (writing) {
      await validateSession(client, request, viewer.id);
      const { rows: [target] } = await client.query(
        `SELECT u.id FROM cinepollis.users u WHERE u.username=$1 AND ${registered}`, [name],
      );
      if (!target) fail(404, "No encontramos esa cuenta.");
      if (target.id === viewer.id) fail(400, "No puedes seguir tu propia cuenta.");
      if (body.enabled) {
        await client.query("INSERT INTO cinepollis.follows(follower_id,followed_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [viewer.id, target.id]);
      } else {
        await client.query("DELETE FROM cinepollis.follows WHERE follower_id=$1 AND followed_id=$2", [viewer.id, target.id]);
      }
      await client.query("UPDATE cinepollis.login_sessions SET last_seen_at=clock_timestamp() WHERE token_hash=$1", [
        // validateSession ya comprobó que la cookie pertenece al usuario.
        tokenDigest(request),
      ]);
      result = await profile(client, name, viewer);
    } else if (action === "search") result = await search(client, url.searchParams.get("q"));
    else if (action === "profile") result = await profile(client, name, viewer);
    else result = await connections(client, name, action, url.searchParams.get("offset"));
    await client.query("COMMIT");
    response.end(JSON.stringify(result));
  } catch (error) {
    await client?.query("ROLLBACK").catch(() => {});
    response.statusCode = error.status || 503;
    response.end(JSON.stringify({ error: error.status ? error.message : "No pudimos cargar o guardar la comunidad. Intenta nuevamente." }));
  } finally { client?.release(); }
}
