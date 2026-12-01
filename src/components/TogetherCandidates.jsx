import { useState } from "react";
import { useResource } from "../application/useResource";
import { plansRequest } from "../services/plansApi";
import { imageUrl } from "../services/interfaceApi";

export default function TogetherCandidates({ username, user, planStore }) {
  const [kind, setKind] = useState("movie");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const candidates = useResource(signal => plansRequest("candidates", {
    params: { username, kind }, signal,
  }), [username, kind, user.id]);
  const existing = planStore.plans.find(plan =>
    plan.kind === kind && !["complete", "cancelled"].includes(plan.state) &&
    (plan.sender.username === username || plan.recipient.username === username));
  async function invite() {
    setBusy(true);
    setMessage("");
    try {
      await planStore.act("invite", { username, kind });
      setMessage("Invitación enviada. Puedes seguir el estado en Planes juntos de tu perfil.");
    } catch (failure) { setMessage(failure.message); }
    finally { setBusy(false); }
  }
  return <section className="watch-together">
    <div><h2>Qué ver juntos</h2><p>Coincidencias en Quiero ver que aún no han visto.</p></div>
    <div className="chips" role="group" aria-label="Tipo de plan">
      <button className={"chip" + (kind === "movie" ? " active" : "")} aria-pressed={kind === "movie"} onClick={() => {setKind("movie"); setMessage("");}}>Películas</button>
      <button className={"chip" + (kind === "tv" ? " active" : "")} aria-pressed={kind === "tv"} onClick={() => {setKind("tv"); setMessage("");}}>Series</button>
    </div>
    {candidates.loading && <p role="status">Buscando coincidencias…</p>}
    {candidates.error && <p role="alert">{candidates.error} <button className="button glass" onClick={candidates.retry}>Reintentar</button></p>}
    {existing ? <p>Ya tienen un plan de este tipo. Consulta su estado en Planes juntos de tu perfil.</p> :
      candidates.data && !candidates.data.titles.length ? <p>No tienen coincidencias de este tipo en Quiero ver.</p> :
      candidates.data && <button className="button light" disabled={busy || planStore.loading || Boolean(planStore.error)} onClick={invite}>{busy ? "Enviando…" : "Invitar a elegir"}</button>}
    {message && <p role="status">{message}</p>}
    {candidates.data && <div className="movie-grid">{candidates.data.titles.map(item => <article className="card together-title" key={item.media_type + ":" + item.id}>
      <a href={"#/" + (kind === "tv" ? "serie/" : "pelicula/") + item.id}>
        <img src={imageUrl(item.backdrop_path || item.poster_path)} alt="" />
        <div className="card-band"><h3>{item.title}</h3><p>{kind === "movie" ? "Película" : "Serie"}</p></div>
      </a>
    </article>)}</div>}
  </section>;
}
