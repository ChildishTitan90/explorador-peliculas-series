import { getPostgres } from "./databases.js";
import { currentUser, validateSession, fail } from "./auth.js";
import { accountEntries } from "./account.js";
import { buildHomeRecommendations } from "./recommendationEngine.js";

const titles = new Map();

async function resolveTitle(kind, id, fetchMissing) {
  const key = kind + ":" + id;
  const cached = titles.get(key);
  if (cached && cached.expires > Date.now()) return cached.item;
  if (!fetchMissing) return null;
  const token = process.env.TMDB_READ_TOKEN || process.env.VITE_TMDB_READ_TOKEN;
  const apiKey = process.env.TMDB_API_KEY || process.env.VITE_TMDB_API_KEY;
  if (!token && !apiKey) return null;
  try {
    const url = new URL("https://api.themoviedb.org/3/" + kind + "/" + id);
    url.searchParams.set("language", "es-MX");
    url.searchParams.set("append_to_response", "keywords");
    if (!token) url.searchParams.set("api_key", apiKey);
    const result = await fetch(url, {
      headers: token ? { Authorization: "Bearer " + token } : {},
      signal: AbortSignal.timeout(5000),
    });
    if (!result.ok) return null;
    const data = await result.json();
    if (data.id !== id) return null;
    const item = {
      id, media_type: kind, title: data.title || data.name,
      genre_ids: (data.genres || []).map(genre => genre.id),
      keyword_ids: (data.keywords?.keywords || data.keywords?.results || []).map(word => word.id),
      overview: data.overview || "",
    };
    if (titles.size >= 128) titles.delete(titles.keys().next().value);
    titles.set(key, { item, expires: Date.now() + 30 * 60 * 1000 });
    return item;
  } catch {
    return null;
  }
}

export default async function recommendations(request, response) {
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "private, no-store");
  let client;
  try {
    if (request.method !== "GET") {
      response.setHeader("Allow", "GET");
      fail(405, "Usa GET para consultar tus recomendaciones.");
    }
    const user = await currentUser(request);
    if (!user) fail(401, "Inicia sesión para descubrir tus recomendaciones.");
    client = await getPostgres().connect();
    await client.query("BEGIN");
    await validateSession(client, request, user.id);
    const entries = await accountEntries(client, user.id);
    const { rows } = await client.query(
      `SELECT t.tmdb_id, max(v.day)::timestamp AT TIME ZONE 'America/Mexico_City' AS last_view
       FROM cinepollis.movie_views v JOIN cinepollis.titles t ON t.id=v.title_id
       WHERE v.user_id=$1 GROUP BY t.tmdb_id`,
      [user.id],
    );
    await client.query("COMMIT");
    client.release();
    client = undefined;
    const lastViews = new Map(rows.map(row => [Number(row.tmdb_id), row.last_view]));
    const data = await buildHomeRecommendations(entries, lastViews, resolveTitle);
    response.statusCode = 200;
    response.end(JSON.stringify({ userId: user.id, ...data }));
  } catch (error) {
    await client?.query("ROLLBACK").catch(() => {});
    response.statusCode = error.status || 503;
    response.end(JSON.stringify({
      error: error.status ? error.message : "No pudimos preparar tus recomendaciones. Intenta nuevamente.",
    }));
  } finally {
    client?.release();
  }
}

