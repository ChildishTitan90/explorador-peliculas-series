import PublicReviews from "../components/PublicReviews";
import PurchaseButton from "../components/PurchaseButton";
import { useAccount } from "../application/AccountContext";
import MyRatingPanel from "./MyRatingPanel";
import TrailerPreview from "../components/TrailerPreview";
import { seriesRatingSummary } from "../domain/ratingSummary";
import SeriesNavigation from "../components/SeriesNavigation";
import { chooseTrailer } from "../services/interfaceApi";
import { useRef, useState } from "react";
import Icon from "../components/Icon";
import { Status, Button, Grid, FavoriteButton } from "../components/ui";
import {
  imageUrl,
  backdrop,
  genres,
  rating,
  year,
  keyOf,
} from "../presentation/moviePresentation";
export default function DetailScreen({
  type,
  resource,
  item,
  saved,
  toggle,
  openModal,
  reviewId,
}) {
  const account = useAccount();
  const [rewatchMessage, setRewatchMessage] = useState("");
  const [rewatchBusy, setRewatchBusy] = useState(false);
  async function rewatch() { setRewatchBusy(true); setRewatchMessage(""); try { await account.rewatch(item); setRewatchMessage("Vista registrada hoy."); } catch (error) { setRewatchMessage(error.message || "No se pudo registrar la vista."); } finally { setRewatchBusy(false); } }
  const [preview, setPreview] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "paused" : "active");
  const position = useRef(0);
  const seriesAverage = type === "tv" && item ? seriesRatingSummary(account.entries, item.id).score : null;
  const video = chooseTrailer(item?.videos?.results);
  const available = video && preview !== "unavailable";
  const sharedWatched = Boolean(item) && saved["ya-vi"].some((entry) => entry.sharedWatched && keyOf(entry) === keyOf(item));
  const inList = (list) => saved[list].some((m) => keyOf(m) === keyOf(item));
  const region = item?.["watch/providers"]?.results?.MX;
  const services = new Map();
  for (const [category, label] of [["flatrate", "Suscripción"], ["rent", "Renta"]]) {
    for (const provider of region?.[category] || []) {
      const name = provider.provider_name;
      const family = /paramount\s*\+|paramount plus/i.test(name) ? "paramount" : /netflix/i.test(name) ? "netflix" : /amazon prime video/i.test(name) ? "amazon-prime" : name.toLowerCase();
      const current = services.get(family);
      if (current) { if (!current.categories.includes(label)) current.categories.push(label); }
      else services.set(family, { ...provider, categories: [label] });
    }
  }
  return (
    <Status resource={resource}>
      {item && (
        <>
          <div
            className="detail-backdrop"
            style={{ backgroundImage: `url(${backdrop(item)})` }}
          >
            {available && preview === "active" && <TrailerPreview video={video.key} title={item.title} start={0} position={position} onStop={setPreview} />}
          </div>
          {available && <button
            className="backdrop-toggle"
            aria-label={preview === "active" ? "Pausar avance de fondo" : "Reproducir avance de fondo"}
            onClick={() => {
              if (preview === "ended") position.current = 0;
              setPreview(preview === "active" ? "paused" : "active");
            }}
          />}
          <a
            className="back-link"
            href={type === "tv" ? "#/series" : "#/peliculas"}
          >
            ← <span>Volver a {type === "tv" ? "series" : "películas"}</span>
          </a>
          <section className="detail-main">
            <p className="eyebrow">{genres(item)}</p>
            <h1>{item.title}</h1>
            <p className="detail-meta">
              ★ {rating(item)} <span>{year(item)}</span>
              <span>
                {type === "tv"
                  ? `${item.number_of_seasons} temporadas`
                  : item.runtime
                    ? `${Math.floor(item.runtime / 60)} h ${item.runtime % 60} min`
                    : "Duración no disponible"}
              </span>
            </p>
            {item.tagline && <h2 className="tagline">{item.tagline}</h2>}
            <p className="synopsis">
              {item.overview ||
                "La sinopsis todavía no está disponible en español."}
            </p>
            <div className="actions">
              {available && <Button
                light
                icon="play"
                onClick={() => { setPreview("paused"); openModal("trailer", item); }}
              >
                Ver tráiler
              </Button>}
              <Button
                className={inList("quiero-ver") ? "watchlist-selected" : ""}
                icon={inList("quiero-ver") ? "check" : "plus"}
                disabled={sharedWatched}
                onClick={() => toggle("quiero-ver", item)}
                aria-pressed={inList("quiero-ver")}
              >
                {inList("quiero-ver") ? "En mi lista" : "Quiero ver"}
              </Button>
              <FavoriteButton liked={inList("favoritos")} item={item} toggle={toggle} />
              <button
                className="icon-button glass"
                aria-label="Compartir enlace"
                onClick={() => openModal("share", item)}
              >
                <Icon name="share" />
              </button>
            </div>
            {type === "movie" && <PurchaseButton key={item.id} item={item} />}
            <div className="watched-actions">
            <button
              className="watched"
              disabled={sharedWatched}
              aria-pressed={inList("ya-vi")}
              onClick={() => toggle("ya-vi", item)}
            >
              <Icon name="check" />
              {inList("ya-vi") ? "Ya la vi" : "Marcar como vista"}
            </button>
              {type === "movie" && account.user && inList("ya-vi") && (
                <button className="button glass" disabled={rewatchBusy} onClick={rewatch}>
                  Volví a verla
                </button>
              )}
            </div>
            {type === "movie" && account.user && inList("ya-vi") && rewatchMessage && (
              <p className="rewatch-feedback" role="status">{rewatchMessage}</p>
            )}
            {services.size === 0 && <p className="watch-unavailable">No disponible para ver en México</p>}
            {services.size > 0 && <div className="watch-icons" aria-label="Disponibilidad en México, datos de JustWatch">
              {[...services.values()].map(provider => <a key={provider.provider_id} href={region.link} target="_blank" rel="noreferrer" title={`${provider.provider_name} · ${provider.categories.join(" y ")} · Datos de JustWatch`} aria-label={`${provider.provider_name}: ${provider.categories.join(" y ")}. Consultar disponibilidad, datos de JustWatch`}>
                {provider.logo_path ? <img src={imageUrl(provider.logo_path, "w92")} alt="" loading="lazy" /> : <span>{provider.provider_name}</span>}
              </a>)}
            </div>}
          </section>

          {type === "tv" && <SeriesNavigation item={item} />}
          {seriesAverage !== null && <p className="series-rating-average">
            Promedio calculado de la serie <strong>★ {Number(seriesAverage).toLocaleString("es-MX")} / 5</strong>
          </p>}
          <PublicReviews key={`community-reviews:${type}:${item.id}:${reviewId || ""}`} item={item} type={type} reviewId={reviewId}>
            <MyRatingPanel key={`my-rating:${type}:${item.id}:${reviewId || ""}`}
              item={item} heading={type === "tv" ? "Tu calificación de la serie" : undefined}
              prompt={type === "tv" ? "Calificar la serie" : undefined}
              editPrompt={type === "tv" ? "Editar mi nota de la serie" : undefined}
              initiallyExpanded={Boolean(reviewId)} />
          </PublicReviews>
          <section className="detail-info">
              <div className="credits">
                <div>
                  <p className="eyebrow">
                    {type === "tv" ? "CREADORES" : "DIRECCIÓN"}
                  </p>
                  <p>
                    {(type === "tv"
                      ? item.created_by
                      : item.credits?.crew.filter(
                          (person) => person.job === "Director",
                        )
                    )
                      ?.map((person) => person.name)
                      .join(" · ") || "Sin información"}
                  </p>
                </div>
                <div>
                  <p className="eyebrow">REPARTO</p>
                  <p>
                    {item.credits?.cast
                      .slice(0, 5)
                      .map((person) => person.name)
                      .join(" · ") || "Sin información"}
                  </p>
                </div>
              </div>
          </section>
          {item.recommendations?.results?.length > 0 && (
            <section className="recommendations">
              <div className="section-heading">
                <h2>Si te gustó {item.title}</h2>
              </div>
              <Grid
                items={item.recommendations.results.slice(0, 3).map((m) => ({
                  ...m,
                  title: m.title || m.name,
                  media_type: type,
                  release_date: m.release_date || m.first_air_date,
                }))}
                {...{ saved, toggle }}
              />
            </section>
          )}
        </>
      )}
    </Status>
  );
}
