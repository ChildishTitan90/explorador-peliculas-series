import { useEffect, useState, useRef } from "react";
import Icon from "../components/Icon";
import HomeRecommendations, { RecommendationRow } from "../components/HomeRecommendations";
import { Status, Heading, Button } from "../components/ui";
import {
  backdrop,
  imageUrl,
  keyOf,
  href,
  year,
  genres,
  rating,
} from "../presentation/moviePresentation";
export default function HomeScreen({ resource, saved, toggle }) {
  const [selected, setSelected] = useState(0);
  const start = useRef(null);
  const opening = useRef(null);
  useEffect(() => () => opening.current?.cancel(), []);

  function openPoster(button, item) {
    if (opening.current) return;
    const destination = href(item);
    if (!button.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      window.location.assign(destination);
      return;
    }

    const originalRoute = location.hash;
    const transform = getComputedStyle(button).transform;
    const animation = button.animate([
      { transform },
      { transform: transform + " scale(1.10)" },
    ], { duration: 330, easing: "ease-in-out", fill: "forwards" });
    opening.current = animation;
    animation.onfinish = () => {
      if (location.hash === originalRoute) window.location.assign(destination);
    };
  }
  const items = resource.data?.featured || [];
  const film = items[selected];
  const inWatchlist = Boolean(
    film && saved["quiero-ver"].some((item) => keyOf(item) === keyOf(film)),
  );
  const move = (delta) => {
    if (!opening.current) setSelected((n) => (n + delta + items.length) % items.length);
  };
  return (
    <>
      <div
        className="ambient home-ambient"
        style={{
          backgroundImage: film
            ? `url(${backdrop(film, "w780")})`
            : undefined,
        }}
      />
      <Status resource={resource}>
        {film && (
          <>
            <section className="home-hero">
              <Heading
                eyebrow="DESCUBRE. SIENTE. REPITE."
                title={
                  <>
                    <span className="desktop-text">
                      Siempre hay otra gran historia.
                    </span>
                    <span className="mobile-text">
                      Tu próxima
                      <br />
                      gran historia.
                    </span>
                  </>
                }
              />
              <div
                className="carousel"
                aria-roledescription="carrusel"
                aria-label="Películas y series destacadas"
                tabIndex="0"
                onKeyDown={(event) => {
                  if (event.key === "ArrowRight") move(1);
                  if (event.key === "ArrowLeft") move(-1);
                }}
                onTouchStart={(event) => {
                  start.current = event.touches[0].clientX;
                }}
                onTouchEnd={(event) => {
                  if (start.current !== null) {
                    const delta =
                      start.current - event.changedTouches[0].clientX;
                    if (Math.abs(delta) > 40) move(delta > 0 ? 1 : -1);
                    start.current = null;
                  }
                }}
              >
                <div className="poster-stage">
                  {items.map((item, i) => {
                    let offset = (i - selected + items.length) % items.length;
                    if (offset > items.length / 2) offset -= items.length;
                    if (Math.abs(offset) > 3) return null;
                    return (
                      <button
                        key={keyOf(item)}
                        className={`poster poster-${Math.abs(offset)}`}
                        style={{ "--offset": offset }}
                        tabIndex={offset === 0 ? 0 : -1}
                        aria-hidden={Math.abs(offset) > 2}
                        aria-label={
                          offset === 0
                            ? `Ver detalles de ${item.title}`
                            : `Seleccionar ${item.title}`
                        }
                        onClick={(event) => {
                          if (offset === 0) openPoster(event.currentTarget, item);
                          else if (!opening.current) setSelected(i);
                        }}
                      >
                        <img
                          src={imageUrl(item.poster_path, "w500")}
                          alt={item.title}
                          decoding="async"
                        />
                      </button>
                    );
                  })}
                </div>
                <button
                  className="icon-button glass carousel-prev"
                  onClick={() => move(-1)}
                  aria-label="Título anterior"
                >
                  <Icon name="left" />
                </button>
                <button
                  className="icon-button glass carousel-next"
                  onClick={() => move(1)}
                  aria-label="Título siguiente"
                >
                  <Icon name="right" />
                </button>
              </div>
              <div className="selected-film" aria-live="polite">
                <h2>{film.title}</h2>
                <p>
                  {year(film)} <span>·</span> {genres(film)} <span>·</span>{" "}
                  ★ {rating(film)}
                </p>
                <div className="actions">
                  <a className="button light" href={href(film)}>
                    Ver detalles
                  </a>
                  <Button
                    type="button"
                    icon={inWatchlist ? "check" : "plus"}
                    className="watchlist-button"
                    onClick={() => toggle("quiero-ver", film)}
                    aria-pressed={inWatchlist}
                  >
                    {inWatchlist ? "En mi lista" : "Quiero ver"}
                  </Button>
                </div>
              </div>
            </section>
            <div className="home-recommendations">
              <RecommendationRow
                row={{ id: "tonight", title: "Historias para tu próxima noche", items: resource.data.catalog || [] }}
                saved={saved} toggle={toggle}
              />
              <div className="catalog-end"><a className="button glass" href="#/explorar">Ver todo el catálogo →</a></div>
            </div>
            <HomeRecommendations saved={saved} toggle={toggle} />
          </>
        )}
      </Status>
    </>
  );
}
