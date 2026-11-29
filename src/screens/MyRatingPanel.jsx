import { useState } from "react";
import { useAccount } from "../application/AccountContext";
import { useResource } from "../application/useResource";
import { fetchSeason } from "../services/interfaceApi";
import { seasonRatingSummary, seriesRatingSummary } from "../domain/ratingSummary";
import { Status } from "../components/ui";
import RatingEditor from "../social/RatingEditor";

function RatingForm({ item, account, heading }) {
  const [notice, setNotice] = useState("");
  const mine = account.entries.find(entry => entry.item.media_type === item.media_type
    && entry.item.id === item.id && entry.score !== null);
  async function save(rating) {
    try {
      await account.saveRating(item, rating);
      setNotice("Calificación guardada en tu cuenta.");
      return true;
    } catch (error) { setNotice(error.message); return false; }
  }
  async function remove() {
    try {
      await account.removeRating(item);
      setNotice(item.media_type === "season"
        ? "Nota general eliminada. Se conservan las notas de los episodios."
        : "Calificación eliminada. El título se conserva en Vistas.");
      return true;
    } catch (error) { setNotice(error.message); return false; }
  }
  return <>
    <RatingEditor key={mine ? mine.id + ":" + mine.score + ":" + mine.review + ":" + mine.spoiler : "new"}
      mine={mine} heading={heading} onSave={save} onDelete={remove} />
    <p role="status">{notice}</p>
  </>;
}

function SeasonRatings({ item, season, account, requested }) {
  const resource = useResource(signal => fetchSeason(item.id, season, signal), [item.id, season]);
  const [mode, setMode] = useState(null);
  const [selected, setSelected] = useState("");
  const episodes = resource.data?.episodes || [];
  const summary = seasonRatingSummary(account.entries, item.id, season);
  const canRateSeason = account.seasonRatingsEnabled;
  const selectedMode = !canRateSeason ? "episode" : mode
    ?? (requested?.item.media_type === "season" ? "season"
      : requested?.item.media_type === "episode" || summary.ratedEpisodes ? "episode" : "season");
  const episode = episodes.find(entry => String(entry.id) === selected)
    || episodes.find(entry => entry.id === requested?.item.id) || episodes[0];
  return <>
    <div className="season-rating-summary" role="status">
      <p>Promedio de la temporada {season}: <strong>{summary.score === null ? "Sin calificar" : summary.score.toFixed(2) + "/5"}</strong></p>
      <p>{summary.source === "episodes"
        ? "Calculado con " + summary.ratedEpisodes + (summary.ratedEpisodes === 1 ? " episodio calificado." : " episodios calificados.")
        : summary.source === "season" ? "Se usa tu valoración general mientras no haya episodios calificados."
          : "Valora la temporada completa o empieza con un episodio."}</p>
    </div>
    <div className="chips rating-mode" role="group" aria-label="Qué quieres calificar">
      <button type="button" className={"chip" + (selectedMode === "season" ? " active" : "")}
        aria-pressed={selectedMode === "season"} disabled={!canRateSeason} onClick={() => setMode("season")}>Temporada completa</button>
      <button type="button" className={"chip" + (selectedMode === "episode" ? " active" : "")}
        aria-pressed={selectedMode === "episode"} onClick={() => setMode("episode")}>Por episodio</button>
    </div>
    {!canRateSeason && <p className="general-rating-help">La valoración de temporadas todavía no está habilitada. Puedes calificar sus episodios.</p>}
    <Status resource={resource}>
      {selectedMode === "season" && resource.data ? <>
        <p className="general-rating-help">Tu valoración general se conserva. Cuando calificas episodios, sus notas determinan el promedio de la temporada.</p>
        <RatingForm key={"season:" + resource.data.id} account={account} heading="Tu valoración general de la temporada" item={{
          id: resource.data.id, media_type: "season", seriesId: item.id, season,
        }} />
      </> : episodes.length ? <>
        <label className="season-select">Episodio
          <select value={episode?.id || ""} onChange={event => setSelected(event.target.value)}>
            {episodes.map(entry => <option key={entry.id} value={entry.id}>{entry.episode_number}. {entry.name}</option>)}
          </select>
        </label>
        {episode && <RatingForm key={episode.id} account={account} heading="Tu calificación del episodio" item={{
          id: episode.id, media_type: "episode", seriesId: item.id, season, episode: episode.episode_number,
        }} />}
      </> : <p>No hay episodios disponibles en esta temporada.</p>}
    </Status>
  </>;
}

export default function MyRatingPanel({ item, type, reviewId }) {
  const account = useAccount();
  const seasons = item.seasons?.filter(season => season.season_number > 0) || [];
  const requested = account.entries.find(entry => entry.id === reviewId);
  const [selection, setSeason] = useState(null);
  const selectedSeason = selection ?? requested?.item.season ?? seasons[0]?.season_number ?? 1;
  const summary = seriesRatingSummary(account.entries, item.id);
  return <section className="social-ratings">
    <h2>Tus calificaciones</h2>
    <p>TMDb · promedio de su comunidad: {item.vote_average?.toFixed(1) || "—"}/10</p>
    {!account.user ? <p><a href="#/acceso">Inicia sesión para guardar tus calificaciones.</a></p>
      : account.loading ? <p role="status">Cargando tus calificaciones…</p>
        : account.error ? <p role="alert">{account.error}</p>
          : type === "tv" ? <>
            <p>{summary.score !== null ? "Tu promedio de la serie es " + summary.score.toFixed(2) + "/5."
              : "Tu promedio se calculará cuando guardes una calificación."}</p>
            {seasons.length ? <>
              <label className="season-select">Temporada
                <select value={selectedSeason} onChange={event => setSeason(Number(event.target.value))}>
                  {seasons.map(season => <option key={season.id} value={season.season_number}>{season.name}</option>)}
                </select>
              </label>
              <SeasonRatings key={selectedSeason} item={item} season={selectedSeason} account={account} requested={requested} />
            </> : <p>No hay temporadas disponibles.</p>}
          </> : <RatingForm item={{ ...item, media_type: "movie" }} account={account} />}
  </section>;
}
