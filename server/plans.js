import { randomInt } from "node:crypto";
import { getPostgres } from "./databases.js";
import { currentUser, readBody, originAllowed, fail, validateSession } from "./auth.js";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function candidates(client, first, second, kind, planId = null) {
  const { rows } = await client.query(
    `SELECT DISTINCT t.id::text AS "titleId", t.tmdb_id AS id, t.kind AS media_type,
       t.title,t.poster_path,t.backdrop_path,t.presentation
     FROM cinepollis.plan_candidates c JOIN cinepollis.titles t ON t.id=c.title_id
     WHERE c.viewer=$1 AND c.friend=$2 AND c.kind=$3
       AND ($4::uuid IS NULL OR NOT EXISTS
         (SELECT 1 FROM cinepollis.passed_titles p WHERE p.plan_id=$4 AND p.title_id=t.id))
     ORDER BY t.id::text`,
    [first, second, kind, planId],
  );
  return rows.map(({ presentation, id, ...item }) => ({ ...presentation, ...item, id: Number(id) }));
}

async function getPlan(client, id) {
  const { rows: [plan] } = await client.query(
    `SELECT p.id,p.kind,p.state,p.title_id::text AS "titleId",
       p.sender_vote AS "senderVote",p.recipient_vote AS "recipientVote",
       p.sender_seen AS "senderSeen",p.recipient_seen AS "recipientSeen",p.updated_at AS "updatedAt",
       jsonb_build_object('id',s.id,'username',s.username,'displayName',s.display_name,'avatarUrl',s.avatar_url) AS sender,
       jsonb_build_object('id',r.id,'username',r.username,'displayName',r.display_name,'avatarUrl',r.avatar_url) AS recipient,
       CASE WHEN t.id IS NULL THEN NULL ELSE jsonb_build_object('id',t.tmdb_id,'media_type',t.kind,
         'title',t.title,'poster_path',t.poster_path,'backdrop_path',t.backdrop_path) END AS title
     FROM cinepollis.shared_plans p
     JOIN cinepollis.users s ON s.id=p.sender JOIN cinepollis.users r ON r.id=p.recipient
     LEFT JOIN cinepollis.titles t ON t.id=p.title_id WHERE p.id=$1`, [id],
  );
  return plan;
}

async function draw(client, plan) {
  const available = await candidates(client, plan.sender, plan.recipient, plan.kind, plan.id);
  const titleId = available.length ? available[randomInt(available.length)].titleId : null;
  await client.query(
    `UPDATE cinepollis.shared_plans SET state=$2,title_id=$3,sender_vote=false,recipient_vote=false,updated_at=now() WHERE id=$1`,
    [plan.id, titleId ? "vote" : "exhausted", titleId],
  );
}

async function lockPlan(client, planId, userId) {
  if (typeof planId !== "string" || !uuidPattern.test(planId)) fail(400, "El plan no es válido.");
  const { rows: [plan] } = await client.query(
    "SELECT * FROM cinepollis.shared_plans WHERE id=$1 AND $2 IN (sender,recipient) FOR UPDATE", [planId, userId],
  );
  if (!plan) fail(404, "No encontramos ese plan.");
  return plan;
}

export default async function plans(request, response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  const url = new URL(request.url, "http://localhost");
  const action = url.pathname.split("/").pop();
  let client;
  try {
    const reading = request.method === "GET" && ["list", "candidates"].includes(action);
    const writing = request.method === "POST" && ["invite", "respond", "vote", "seen", "cancel"].includes(action);
    if (!reading && !writing) fail(405, "Método o ruta no admitidos.");
    if (writing && !originAllowed(request)) fail(403, "Origen de solicitud no permitido.");
    const user = await currentUser(request);
    if (!user) fail(401, "Inicia sesión para ver tus planes.");
    const body = writing ? await readBody(request) : null;
    if (writing && body.userId !== user.id) fail(409, "La cuenta cambió. Recarga tus datos.");
    client = await getPostgres().connect();
    await client.query("BEGIN");
    await validateSession(client, request, user.id);
    let result;
    if (action === "list") {
      const { rows } = await client.query(
        "SELECT id FROM cinepollis.shared_plans WHERE $1 IN(sender,recipient) ORDER BY updated_at DESC,id DESC", [user.id],
      );
      result = { plans: await Promise.all(rows.map(row => getPlan(client, row.id))) };
    } else if (action === "candidates" || action === "invite") {
      const name = String(writing ? body.username || "" : url.searchParams.get("username") || "").trim().replace(/^@/, "").toLowerCase();
      const kind = writing ? body.kind : url.searchParams.get("kind");
      if (!/^[a-z0-9_]{3,24}$/.test(name) || !["movie","tv"].includes(kind)) fail(400, "El usuario o tipo de título no es válido.");
      const { rows: [friend] } = await client.query(
        "SELECT id FROM cinepollis.users WHERE username=$1 AND email IS NOT NULL AND password_hash IS NOT NULL", [name],
      );
      if (!friend) fail(404, "No encontramos esa cuenta.");
      if (friend.id === user.id) fail(400, "Elige otra persona para el plan.");
      const titles = await candidates(client, user.id, friend.id, kind);
      if (action === "candidates") result = { titles };
      else {
        if (!titles.length) fail(409, "Necesitan al menos un título en común que ninguno haya visto.");
        const { rows: [plan] } = await client.query(
          "INSERT INTO cinepollis.shared_plans(sender,recipient,kind) VALUES($1,$2,$3) RETURNING id",
          [user.id,friend.id,kind],
        );
        result = { plan: await getPlan(client, plan.id) };
      }
    } else {
      const plan = await lockPlan(client, body.planId, user.id);
      const isSender = plan.sender === user.id;
      if (action === "respond") {
        if (plan.state !== "invited" || isSender || typeof body.accept !== "boolean") fail(409, "La invitación ya no está pendiente.");
        if (body.accept) await draw(client, plan);
        else await client.query("UPDATE cinepollis.shared_plans SET state='cancelled',updated_at=now() WHERE id=$1", [plan.id]);
      } else if (action === "vote") {
        if (plan.state !== "vote" || typeof body.accept !== "boolean" || String(plan.title_id) !== String(body.titleId)) fail(409, "La propuesta cambió. Actualiza el plan.");
        if (isSender ? plan.sender_vote : plan.recipient_vote) fail(409, "Ya respondiste a esta propuesta.");
        if (!body.accept) {
          await client.query("INSERT INTO cinepollis.passed_titles(plan_id,title_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [plan.id,plan.title_id]);
          await draw(client, plan);
        } else {
          await client.query(
            "SELECT user_id FROM cinepollis.entries WHERE title_id=$1 AND user_id IN ($2,$3) ORDER BY user_id FOR UPDATE",
            [plan.title_id, plan.sender, plan.recipient],
          );
          const valid = await candidates(client, plan.sender, plan.recipient, plan.kind, plan.id);
          if (!valid.some(title => title.titleId === String(plan.title_id))) {
            await draw(client, plan);
          } else {
            const column = isSender ? "sender_vote" : "recipient_vote";
            const both = isSender ? plan.recipient_vote : plan.sender_vote;
            await client.query(`UPDATE cinepollis.shared_plans SET ${column}=true,state=$2,updated_at=now() WHERE id=$1`,
              [plan.id, both ? "agreed" : "vote"]);
          }
        }
      } else if (action === "seen") {
        if (plan.state !== "agreed") fail(409, "Ambas personas deben aceptar el título primero.");
        if (plan.kind === "movie") {
          await client.query("SELECT cinepollis.record_movie($1,$2,$3)", [user.id,plan.title_id,plan.id]);
        } else {
          const column = isSender ? "sender_seen" : "recipient_seen";
          const otherSeen = isSender ? plan.recipient_seen : plan.sender_seen;
          await client.query(`UPDATE cinepollis.shared_plans SET ${column}=coalesce(${column},cinepollis.today_mx()),state=$2,updated_at=now() WHERE id=$1`,
            [plan.id, otherSeen ? "complete" : "agreed"]);
          await client.query(
            `INSERT INTO cinepollis.entries(user_id,title_id,watched_at,watchlist) VALUES($1,$2,now(),false)
             ON CONFLICT(user_id,title_id) DO UPDATE SET watched_at=coalesce(cinepollis.entries.watched_at,excluded.watched_at),watchlist=false`,
            [user.id, plan.title_id],
          );
        }
      } else if (action === "cancel") {
        if (["complete","cancelled"].includes(plan.state)) fail(409, "Este plan ya terminó.");
        await client.query("UPDATE cinepollis.shared_plans SET state='cancelled',updated_at=now() WHERE id=$1", [plan.id]);
      }
      result = { plan: await getPlan(client, plan.id) };
    }
    await client.query("COMMIT");
    response.end(JSON.stringify(result));
  } catch (error) {
    await client?.query("ROLLBACK").catch(() => {});
    response.statusCode = error.code === "23505" ? 409 : error.status || 503;
    response.end(JSON.stringify({ error: error.code === "23505" ? "Ya tienen un plan activo de este tipo." : error.status ? error.message : "No pudimos actualizar los planes. Intenta nuevamente." }));
  } finally { client?.release(); }
}
