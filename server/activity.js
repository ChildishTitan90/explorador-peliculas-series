import { getPostgres } from "./databases.js";
import { readCursor, nextCursor } from "./pagination.js";

export async function activityPage(pool, cursor) {
  const { rows } = await pool.query(
    `SELECT id,actor,title,score,review,spoiler,published_at,
       to_char(published_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_date
     FROM cinepollis.public_activity
     WHERE ($1::timestamptz IS NULL OR (published_at,id)<($1::timestamptz,$2::uuid))
     ORDER BY published_at DESC,id DESC LIMIT 21`,
    [cursor?.date || null, cursor?.id || null],
  );
  return {
    entries: rows.slice(0, 20).map(row => ({
      id: row.id, actor: row.actor, title: row.title, score: Number(row.score),
      review: row.review, spoiler: row.spoiler, date: row.published_at,
    })),
    nextCursor: nextCursor(rows, 20),
  };
}

export default async function activity(request, response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  if (request.method !== "GET") {
    response.statusCode = 405;
    response.end(JSON.stringify({ error: "Método no admitido." }));
    return;
  }
  try {
    const url = new URL(request.url, "http://localhost");
    const cursor = readCursor(url.searchParams.get("cursor"));
    response.end(JSON.stringify(await activityPage(getPostgres(), cursor)));
  } catch (error) {
    response.statusCode = error.status || 503;
    response.end(JSON.stringify({ error: error.status ? error.message : "No pudimos cargar la comunidad. Intenta nuevamente." }));
  }
}
