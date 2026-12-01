import { useEffect, useRef, useState } from "react";
import { imageUrl } from "../services/interfaceApi";
import { plansRequest } from "../services/plansApi";

function Roulette({ plan, onClose, onVote, busy, error }) {
  const dialog = useRef(null);
  const stage = useRef(null);
  const [reel, setReel] = useState([]);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [started, setStarted] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [skip, setSkip] = useState(false);
  const friend = plan.friend;
  useEffect(() => {
    const controller = new AbortController();

    plansRequest("candidates", { params: { username: friend.username, kind: plan.kind }, signal: controller.signal })
      .then(async result => {
        const items = [...result.titles.filter(item => item.id !== plan.title.id), plan.title];
        await Promise.all(items.map(item => new Promise(resolve => {
          const img = new Image();
          const finish = () => resolve();
          img.onload = finish; img.onerror = finish;
          img.src = imageUrl(item.poster_path || item.backdrop_path, "w500");
        })));
        if (!controller.signal.aborted) setReel(items);
      }).catch(error => { if (error.name !== "AbortError") setLoadError("No pudimos cargar los títulos."); });
    return () => controller.abort();
  }, [friend.username, plan.kind, plan.title, attempt]);
  useEffect(() => {
    const modal = dialog.current;
    if (!modal.open) modal.showModal();
    return () => { if (modal.open) modal.close(); };
  }, []);
  useEffect(() => {

    if (!reel.length) return;
    const cards = [...stage.current.children];
    const start = performance.now();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame;
    function paint(now) {
      const progress = reduced || skip ? 1 : Math.min(1, Math.max(0, now - start - 1200) / (1900 * 4 / 3));
      const turns = 1.65 * (1 - progress) ** 2;
      cards.forEach((card, index) => {
        const angle = 2 * Math.PI * ((index - (cards.length - 1)) / cards.length + turns);
        const depth = (1 + Math.cos(angle)) / 2;
        const x = Math.sin(angle) * .96 + (1 - depth) * .42;
        card.style.transform = "translate(-50%, -50%) translateX(" + x * 100 + "%) rotateY(" + (-20 * Math.sin(angle)) + "deg) scale(" + (.65 + .35 * depth) + ")";
        card.style.zIndex = String(Math.round(depth * 100));
        card.style.opacity = String(.38 + depth * .62);
      });
      setStarted(true);
      if (progress < 1) frame = requestAnimationFrame(paint);
      else setRevealed(true);
    }
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [reel, skip]);

  return <dialog className="roulette-dialog" ref={dialog} aria-label="Ruleta de planes juntos" onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <button className="roulette-close" aria-label="Cerrar ruleta" onClick={onClose}>×</button>
    <h2>{revealed ? "Su elección" : "Eligiendo qué ver juntos"}</h2>
    {!reel.length && (loadError ? <p role="alert">{loadError} <button className="button glass" onClick={() => { setLoadError(""); setAttempt(value => value + 1); }}>Reintentar</button></p> : <p role="status">Preparando la ruleta…</p>)}
    <div className="roulette-stage" ref={stage} aria-hidden="true" style={{ visibility: started ? "visible" : "hidden" }}>{reel.map(item =>
      <div className="roulette-poster" key={item.media_type + ":" + item.id}>
        <img className={revealed && item.id === plan.title.id ? "winner" : ""} src={imageUrl(item.poster_path || item.backdrop_path, "w500")} onError={event => { event.currentTarget.onerror = null; event.currentTarget.src = "/images/placeholder.svg"; }} alt="" />
      </div>)}</div>
    <div className="roulette-result" aria-live="polite">{revealed && plan.title.title}</div>
    {error && <p role="alert">{error}</p>}
    {revealed ? <div className="roulette-votes">
      <button className="button roulette-accept" disabled={busy} onClick={() => onVote(true)}>Aceptar</button>
      <button className="button glass" disabled={busy} onClick={() => onVote(false)}>Elegir otra</button>
    </div> : reel.length > 0 && <button className="button glass" onClick={() => setSkip(true)}>Saltar animación</button>}
  </dialog>;
}

function PlanCard({ plan, user, act, refreshAccount, open, openRoulette, closeRoulette }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const isSender = plan.sender.id === user.id;
  const friend = isSender ? plan.recipient : plan.sender;
  const voted = isSender ? plan.senderVote : plan.recipientVote;
  const seen = isSender ? plan.senderSeen : plan.recipientSeen;
  const needsVote = plan.state === "vote" && !voted && plan.title;

  async function action(name, values = {}) {
    setBusy(true);
    setError("");
    try {
      await act(name, { planId: plan.id, ...values });
      if (name === "seen") refreshAccount();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <article className="plan-card">
    <header><strong>{plan.kind === "tv" ? "Serie" : "Película"} · Tú y {friend.displayName}</strong></header>
    {plan.state === "invited" && <><p>{isSender ? "Invitación enviada. Esperando a " + friend.displayName + "." : friend.displayName + " te invita a elegir qué ver juntos."}</p>
      {!isSender && <div className="plan-actions"><button className="button light" disabled={busy} onClick={() => action("respond", { accept: true })}>Aceptar invitación</button>
        <button className="button glass" disabled={busy} onClick={() => action("respond", { accept: false })}>Rechazar</button></div>}</>}
    {open && <Roulette key={plan.titleId} plan={{...plan, friend}} busy={busy} error={error} onClose={closeRoulette}
      onVote={accept => action("vote", { accept, titleId: plan.titleId })} />}
    {plan.title && ["vote", "agreed", "complete"].includes(plan.state) && (!needsVote || !open) && <div className="plan-choice">
      <img src={imageUrl(plan.title.poster_path || plan.title.backdrop_path, "w185")} alt="" />
      <div><a href={"#/" + (plan.kind === "tv" ? "serie/" : "pelicula/") + plan.title.id}>{plan.title.title} ↗</a>
        {plan.state === "vote" && <p>{voted ? "Aceptaste. Esperando a " + friend.displayName + "." : "¿Quieren ver este título?"}</p>}
        {plan.state === "agreed" && <p>{seen ? "Esperando a que " + friend.displayName + " confirme que ya la vio." : "Ambos aceptaron este plan."}</p>}
        {plan.state === "complete" && <p>Plan completado · Ambos la vieron.</p>}
      </div>
    </div>}
    {needsVote && !open && <button className="button glass" onClick={openRoulette}>Retomar votación</button>}
    {plan.state === "exhausted" && <p>Se agotaron las coincidencias. Pueden cancelar y crear un nuevo plan.</p>}
    {plan.state === "agreed" && !seen && <button className="button glass" disabled={busy} onClick={() => action("seen")}>Ya la vimos</button>}
    {!["complete", "cancelled"].includes(plan.state) && <button className="button glass" disabled={busy} onClick={() => action("cancel")}>Cancelar plan</button>}
    {error && <p role="alert">{error}</p>}
  </article>;
}

export default function SharedPlans({ store, user, refreshAccount }) {
  const plans = store.plans;
  const [dismissed, setDismissed] = useState([]);
  const token = plan => plan.id + ":" + plan.titleId;
  const awaiting = plans.filter(plan => plan.state === "vote" && plan.title &&
    !(plan.sender.id === user.id ? plan.senderVote : plan.recipientVote));
  const active = awaiting.find(plan => !dismissed.includes(token(plan)));
  const groups = [
    ["Planes actuales", plans.filter(plan => !["invited", "complete", "cancelled"].includes(plan.state)), "Sin planes en curso."],
    ["Solicitudes enviadas y recibidas", plans.filter(plan => plan.state === "invited"), "Sin solicitudes pendientes."],
    ["Vistas en planes", plans.filter(plan => plan.state === "complete"), "Aquí aparecerán los títulos cuando ambos confirmen que los vieron."],
  ];
  return <section className="shared-plans"><h2>Planes juntos</h2>
    {store.loading && <p role="status">Cargando planes…</p>}
    {store.error && <p role="alert">{store.error} <button className="button glass" onClick={store.refresh}>Reintentar</button></p>}
    {!store.loading && !store.error && groups.map(([heading, entries, empty]) => <div key={heading}>
      <h3>{heading}</h3>{entries.length ? entries.map(plan => <PlanCard key={plan.id} plan={plan} user={user} act={store.act} refreshAccount={refreshAccount}
        open={active?.id === plan.id}
        closeRoulette={() => setDismissed(values => [...values, token(plan)])}
        openRoulette={() => setDismissed(values => values.filter(value => value !== token(plan)))} />) : <p>{empty}</p>}
    </div>)}
  </section>;
}
