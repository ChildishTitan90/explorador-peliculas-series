import { useEffect, useId, useRef, useState } from "react";
import { useAccount } from "../application/AccountContext";
import { useResource } from "../application/useResource";
import { nextRecommendationBatch } from "../domain/recommendationRotation";
import { FavoriteButton } from "./ui";
import Icon from "./Icon";
import { genres, href, imageUrl, keyOf, rating, year } from "../presentation/moviePresentation";
import "./HomeRecommendations.css";

async function loadRecommendations(signal) {
  let response;
  try {
    response = await fetch("/api/recommendations", {
      credentials: "same-origin", cache: "no-store", signal,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("No pudimos conectar con tus recomendaciones. Intenta nuevamente.", { cause: error });
  }
  let data;
  try { data = await response.json(); }
  catch { throw new Error("No pudimos cargar tus recomendaciones. Intenta nuevamente."); }
  if (!response.ok) throw new Error(data.error || "No pudimos cargar tus recomendaciones.");
  return data;
}

export function RecommendationRow({ row, saved, toggle, refresh }) {
  const track = useRef(null);
  const trackId = useId();
  const headingId = useId();
  const [edges, setEdges] = useState({ previous: false, next: false });
  useEffect(() => {
    const element = track.current;
    const update = () => {
      const previous = element.scrollLeft > 2;
      const next = element.scrollLeft + element.clientWidth < element.scrollWidth - 2;
      setEdges(current => current.previous === previous && current.next === next
        ? current : { previous, next });
    };
    const frame = requestAnimationFrame(() => {
      element.scrollTo({ left: 0, behavior: "instant" });
      update();
    });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    element.addEventListener("scroll", update, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      element.removeEventListener("scroll", update);
    };
  }, [row.items]);
  function move(direction) {
    const element = track.current;
    element.scrollBy({
      left: direction * element.clientWidth * 0.85,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }
  return (
    <section className="recommendation-row" aria-labelledby={headingId}>
      <div className="section-heading recommendation-heading">
        <h2 id={headingId}>{row.title}</h2>
        <div className="recommendation-controls">
          {refresh && <button type="button" className="recommendation-refresh"
            disabled={refresh.disabled} onClick={refresh.onClick} aria-controls={trackId}
            aria-label={refresh.exhausted ? "Volver a mezclar las recomendaciones para ti" : "Mostrar otras recomendaciones para ti"}>
            <Icon name="refresh" /><span>{refresh.exhausted ? "Volver a mezclar" : "Ver otras"}</span>
          </button>}
          <button type="button" className="icon-button" disabled={!edges.previous}
            aria-controls={trackId} aria-label={"Anteriores: " + row.title} onClick={() => move(-1)}>
            <Icon name="left" />
          </button>
          <button type="button" className="icon-button" disabled={!edges.next}
            aria-controls={trackId} aria-label={"Siguientes: " + row.title} onClick={() => move(1)}>
            <Icon name="right" />
          </button>
        </div>
      </div>
      <ul className="recommendation-track" id={trackId} ref={track} tabIndex={0}
        aria-labelledby={headingId} onKeyDown={event => {
          if (event.target !== event.currentTarget) return;
          if (["ArrowLeft", "ArrowRight"].includes(event.key)) {
            event.preventDefault();
            move(event.key === "ArrowLeft" ? -1 : 1);
          }
        }}>
        {row.items.map(item => (
          <li className="recommendation-card" key={keyOf(item)}>
            <a href={href(item)}>
              <img src={imageUrl(item.backdrop_path || item.poster_path, "w500")} alt=""
                loading="lazy" decoding="async" width="500" height="281" />
              <div className="recommendation-card-copy">
                <h3 title={item.title}>{item.title}</h3>
                <p><span className="warm">★ {rating(item)}</span> · {year(item)} · {genres(item)}</p>
              </div>
            </a>
            <FavoriteButton liked={saved.favoritos.some(film => keyOf(film) === keyOf(item))}
              item={item} toggle={toggle} className="recommendation-favorite" />
          </li>
        ))}
      </ul>
      {refresh && <p className="recommendation-feedback" role="status">{refresh.message}</p>}
    </section>
  );
}

export function RecommendationRows({ rows, saved, toggle, refresh }) {
  return <div className="personal-recommendations">
    {rows.filter(row => row.items.length).map(row =>
      <RecommendationRow key={row.id} row={row} saved={saved} toggle={toggle}
        refresh={row.id === "for-you" ? refresh : undefined} />)}
  </div>;
}

const roundFinished = "Ya recorriste todas las sugerencias. Pulsa «Volver a mezclar» para iniciar otra ronda.";

function RefreshableRecommendations({ data, saved, toggle, round, setRound }) {
  const firstItems = data.rows.find(row => row.id === "for-you").items;
  const candidates = data.forYouCandidates || firstItems;
  // Se conserva la ronda al actualizar favoritos o recibir el mismo catálogo.
  // Cambiar de cuenta, de candidatas o recargar Inicio inicia otra selección.
  const source = data.userId + ":" + candidates.map(keyOf).sort().join(",");
  const initialShown = new Set(firstItems.map(keyOf));
  const exhausted = candidates.every(item => initialShown.has(keyOf(item)));
  const current = round?.source === source ? round : {
    items: firstItems, shown: [...initialShown], exhausted,
    message: exhausted ? roundFinished : "",
  };

  function refresh() {
    const next = nextRecommendationBatch(candidates, current.shown);
    setRound({ source, ...next,
      message: next.exhausted ? roundFinished
        : next.restarted ? "Nueva ronda de recomendaciones." : "Otras recomendaciones para ti.",
    });
  }

  const rows = data.rows.map(row => row.id === "for-you" ? { ...row, items: current.items } : row);
  return <RecommendationRows rows={rows} saved={saved} toggle={toggle}
    refresh={{ exhausted: current.exhausted, message: current.message,
      disabled: candidates.length < 2, onClick: refresh }} />;
}

function RecommendationsSkeleton() {
  return (
    <section className="personal-recommendations recommendation-loading" aria-busy="true" role="status">
      <span className="recommendation-loading-label">Cargando tus recomendaciones…</span>
      <div className="recommendation-skeleton-content" aria-hidden="true">
        {[0, 1, 2].map(row => (
          <div className="recommendation-row" key={row}>
            <div className="section-heading recommendation-heading">
              <span className={"recommendation-placeholder recommendation-skeleton-heading" + (row === 2 ? " is-short" : "")} />
              <div className="recommendation-controls">
                {row === 2 && <span className="recommendation-placeholder recommendation-skeleton-refresh" />}
                <span className="recommendation-placeholder recommendation-skeleton-circle" />
                <span className="recommendation-placeholder recommendation-skeleton-circle" />
              </div>
            </div>
            <ul className="recommendation-track recommendation-skeleton-track">
              {[0, 1, 2, 3, 4, 5].map(card => (
                <li className="recommendation-card" key={card}>
                  <div className="recommendation-placeholder recommendation-skeleton-image" />
                  <div className="recommendation-card-copy">
                    <span className="recommendation-placeholder recommendation-skeleton-title" />
                    <span className="recommendation-placeholder recommendation-skeleton-meta" />
                  </div>
                </li>
              ))}
            </ul>
            {row === 2 && <div className="recommendation-feedback" />}
          </div>
        ))}
      </div>
    </section>
  );
}

function SignedRecommendations({ account, saved, toggle }) {
  const resource = useResource(loadRecommendations, [account.user.id, account.entries]);
  const [round, setRound] = useState(null);
  if (resource.loading) return <RecommendationsSkeleton />;
  if (resource.error) return (
    <section className="recommendation-notice" role="alert">
      <p>{resource.error}</p>
      <button className="button glass" onClick={resource.retry}>Volver a intentar</button>
    </section>
  );
  if (resource.data?.userId !== account.user.id) return null;
  if (!resource.data.rows.some(row => row.items.length)) return (
    <section className="recommendation-notice">
      <h2>Para Ti</h2>
      <p>Marca los títulos que ya viste y califica tus favoritos para descubrir nuevas historias.</p>
      <a href="#/explorar">Explorar el catálogo →</a>
    </section>
  );
  return <RefreshableRecommendations data={resource.data} saved={saved} toggle={toggle}
    round={round} setRound={setRound} />;
}

export default function HomeRecommendations({ saved, toggle }) {
  const account = useAccount();
  if (!account?.user || account.loading || account.error) return null;
  return <SignedRecommendations key={account.user.id} account={account} saved={saved} toggle={toggle} />;
}

