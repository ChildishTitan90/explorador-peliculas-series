import { useAccount } from "../application/AccountContext";
import { seasonRatingSummary } from "../domain/ratingSummary";
import { Status } from "../components/ui";
import PublicReviews from "../components/PublicReviews";
import SeriesNavigation from "../components/SeriesNavigation";
import { episodesHref, href, imageUrl } from "../presentation/moviePresentation";
import MyRatingPanel from "./MyRatingPanel";

const episodeMeta = episode => "Episodio " + episode.episode_number + (episode.runtime ? " · " + episode.runtime + " min" : "");

function EpisodeScreen({ item, season, chapter, reviewId }) {
  const rated = { id: chapter.id, media_type: "episode", seriesId: item.id, season, episode: chapter.episode_number };
  return <>
    <a className="episode-back-link" href={episodesHref(item.id, season)}>← Volver a episodios</a>
    <div className="episode-detail">
      <img src={imageUrl(chapter.still_path || item.backdrop_path, "w780")} alt="" />
      <div>
        <p className="eyebrow">Temporada {season} · {episodeMeta(chapter)}</p>
        <h1>{chapter.name}</h1>
        <a className="episode-series-link" href={href(item)}>{item.title}</a>
        <p>{chapter.overview || "La sinopsis de este episodio todavía no está disponible."}</p>
      </div>
    </div>
    <PublicReviews item={rated} type="episode" reviewId={reviewId}>
      <MyRatingPanel item={rated} heading="Tu calificación del episodio"
        prompt="Calificar el episodio" initiallyExpanded={Boolean(reviewId)} />
    </PublicReviews>
  </>;
}

function EpisodeList({ item, seasons, number, data, reviewId }) {
  const account = useAccount();
  const summary = seasonRatingSummary(account.entries, item.id, number);
  const scores = new Map(account.entries
    .filter(({ item: rated, score }) => rated.media_type === "episode"
      && rated.seriesId === item.id && rated.season === number && score !== null)
    .map(({ item: rated, score }) => [rated.episode, score]));
  const seasonTitle = { id: data.id, media_type: "season", seriesId: item.id, season: number };
  return <>
    <div className="episode-list-tools">
      <label className="season-select">
        Temporada
        <select value={number} onChange={event => { location.hash = episodesHref(item.id, Number(event.target.value)); }}>
          {seasons.map(season => <option key={season.id} value={season.season_number}>{season.name}</option>)}
        </select>
      </label>
      {summary.score !== null && <p className="series-rating-average">Tu promedio de la temporada <strong>★ {summary.score.toLocaleString("es-MX")} / 5</strong></p>}
    </div>
    {account.user && account.seasonRatingsEnabled && <MyRatingPanel key={reviewId || data.id} item={seasonTitle}
      heading="Tu calificación de la temporada" prompt="Calificar la temporada"
      editPrompt="Editar mi nota de la temporada" initiallyExpanded={Boolean(reviewId)} />}
    {data.episodes?.length ? <ul className="episode-list">
      {data.episodes.map(chapter => <li key={chapter.id}>
        <a className="episode-row" href={episodesHref(item.id, number, chapter.episode_number)}>
          <img src={imageUrl(chapter.still_path || item.backdrop_path, "w300")} alt="" loading="lazy" />
          <div>
            <p className="eyebrow">{episodeMeta(chapter)}</p>
            <h3>{chapter.name}</h3>
            {scores.has(chapter.episode_number) && <small className="warm">Tu nota · ★ {scores.get(chapter.episode_number).toLocaleString("es-MX")} / 5</small>}
          </div>
          <span aria-hidden="true">›</span>
        </a>
      </li>)}
    </ul> : <p>No hay episodios disponibles en esta temporada.</p>}
  </>;
}

export default function SeasonScreen({ item, seasons, number, resource, episode, reviewId }) {
  const data = resource.data;
  const chapter = data?.episodes?.find(entry => entry.episode_number === episode);
  return <section className="series-episodes">
    {episode === null && <>
      <h1>{item.title}</h1>
      <SeriesNavigation item={item} season={number ?? null} />
    </>}
    <Status resource={resource}>
      {episode !== null ? chapter
        ? <EpisodeScreen key={chapter.id + ":" + (reviewId || "")} {...{ item, chapter, reviewId }} season={number} />
        : <><a className="episode-back-link" href={episodesHref(item.id, number)}>← Volver a episodios</a>
          <p>Este episodio no está disponible.</p></>
        : data ? <EpisodeList {...{ item, seasons, number, data, reviewId }} />
          : <p>No hay temporadas disponibles.</p>}
    </Status>
  </section>;
}
