import { useEffect, useId, useRef, useState } from "react";
import { imageUrl } from "../services/interfaceApi";
import Icon from "./Icon";
import { seasonRatingSummary } from "../domain/ratingSummary";

function AccountReview({ entry, own }) {
  const [showSpoiler, setShowSpoiler] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const text = useRef(null);
  const id = useId();
  const hidden = entry.spoiler && !own && !showSpoiler;

  useEffect(() => {
    const paragraph = text.current;
    if (!paragraph || !entry.review || hidden) return;
    let active = true;
    function measure() {
      if (!active) return;
      const lineHeight = Number.parseFloat(window.getComputedStyle(paragraph).lineHeight);
      // Mide siempre contra dos líneas, incluso cuando el comentario está abierto.
      setOverflows(paragraph.scrollHeight > lineHeight * 2 + 1);
    }
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(paragraph);
    if (!observer) window.addEventListener("resize", measure);
    document.fonts?.ready.then(measure);
    return () => {
      active = false;
      observer?.disconnect();
      if (!observer) window.removeEventListener("resize", measure);
    };
  }, [entry.review, hidden]);

  return <div className="account-review">
    <div className="account-review-heading">
      <h4>{own ? "Tu comentario" : "Comentario"}
        {own && entry.review && entry.spoiler && <span title="Marcado como spoiler para otras personas."> · Spoiler</span>}
      </h4>
      {!hidden && entry.review && (overflows || expanded) && <button type="button" className="account-review-toggle"
        aria-expanded={expanded} aria-controls={id}
        aria-label={(expanded ? "Ver menos" : "Ver más") + " del comentario de " + entry.item.title}
        onClick={() => setExpanded(value => !value)}>{expanded ? "Ver menos" : "Ver más"}</button>}
    </div>
    {hidden && entry.review ? <div className="account-review-preview">
      <button type="button" className="spoiler-button" onClick={() => setShowSpoiler(true)}>Contiene spoilers · Mostrar crítica</button>
    </div> : <p id={id} ref={text}
      className={"account-review-text" + (expanded ? " expanded" : "") + (!entry.review ? " account-review-empty" : "")}>
      {entry.review || "Sin comentario."}
    </p>}
  </div>;
}

function HistoryTitle({ entry, own, entries }) {
  const { item } = entry;
  const episode = item.media_type === "episode";
  const season = item.media_type === "season";
  const summary = season ? seasonRatingSummary(entries, item.seriesId, item.season) : null;
  const link = "#/" + (item.media_type === "movie" ? "pelicula/" : "serie/") + (episode || season ? item.seriesId : item.id)
    + (own && entry.score !== null ? "?critica=" + entry.id : "");
  return <article className={"card account-title" + (entry.sharedWith?.length ? " shared-viewing" : "")}>
    <a href={link}><img loading="lazy" alt="" src={imageUrl(item.backdrop_path || item.poster_path)} />
      <div className="card-band">
        <h3>{item.title}</h3>
        {entry.sharedWith?.length > 0 && <p className="shared-with">Vista con {entry.sharedWith.map(person => person.displayName).join(", ")}</p>}
        {episode && <p>Temporada {item.season} · Episodio {item.episode}</p>}
        {entry.score !== null && <p className="warm">{season ? "Valoración general" : own ? "Tu calificación" : "Calificación"} · {entry.score}/5</p>}
        {summary?.source === "episodes" && <p>Promedio de temporada · {summary.score.toFixed(2)}/5</p>}
      </div>
    </a>
    {entry.score !== null && <AccountReview key={entry.review + ":" + entry.spoiler + ":" + own} entry={entry} own={own} />}
  </article>;
}

export default function AccountHistory({ entries, own = false, pageSize }) {
  const [selection, setSelection] = useState({ count: entries.length, page: 0 });
  const grid = useRef(null);
  const id = useId();
  const pages = pageSize ? Math.ceil(entries.length / pageSize) : 1;
  const lastPage = Math.max(0, pages - 1);
  const page = Math.min(selection.page, lastPage);
  if (selection.count !== entries.length) {
    setSelection({ count: entries.length, page });
  }
  const visible = pageSize ? entries.slice(page * pageSize, (page + 1) * pageSize) : entries;
  function changePage(next) {
    setSelection({ count: entries.length, page: Math.max(0, Math.min(next, lastPage)) });
    if (grid.current?.getBoundingClientRect().top < 0) {
      grid.current.scrollIntoView({ block: "start", behavior: "auto" });
    }
  }
  return <>
    <div id={id} ref={grid} className="movie-grid account-history-grid">
      {visible.map(entry => <HistoryTitle key={entry.id} entry={entry} own={own} entries={entries} />)}
    </div>
    {pages > 1 && <nav className="account-history-pagination" aria-label="Paginación de títulos">
      <button type="button" className="icon-button account-page-button" aria-label="Vista anterior"
        aria-controls={id} disabled={page === 0} onClick={() => changePage(page - 1)}><Icon name="left" /></button>
      <span role="status" aria-live="polite" aria-atomic="true">Vista {page + 1} de {pages}</span>
      <button type="button" className="icon-button account-page-button" aria-label="Vista siguiente"
        aria-controls={id} disabled={page === lastPage} onClick={() => changePage(page + 1)}><Icon name="right" /></button>
    </nav>}
  </>;
}
