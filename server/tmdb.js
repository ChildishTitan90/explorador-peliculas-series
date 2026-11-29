import { fail } from "./auth.js";

async function requestTitle(path, key, token) {
  const url = new URL("https://api.themoviedb.org/3" + path);
  url.searchParams.set("language", "es-MX");
  if (!token) url.searchParams.set("api_key", key);
  let response;
  try {
    response = await fetch(url, {
      headers: token ? { Authorization: "Bearer " + token } : {},
      signal: AbortSignal.timeout(8000),
    });
  } catch { fail(503, "No pudimos consultar el título. Intenta nuevamente."); }
  if (response.status === 404) fail(404, "El título no existe en TMDb.");
  if (!response.ok) fail(503, "No pudimos validar el título en TMDb.");
  try { return await response.json(); }
  catch { fail(503, "No pudimos leer el título de TMDb."); }
}

export async function tmdbTitle(identity) {
  const { kind, id, seriesId, season, episode } = identity || {};
  if (!["movie", "tv", "season", "episode"].includes(kind) || !Number.isSafeInteger(id) || id <= 0) {
    fail(400, "El título no es válido.");
  }
  const part = kind === "season" || kind === "episode";
  if (part && (!Number.isSafeInteger(seriesId) || seriesId <= 0 || !Number.isSafeInteger(season) || season < 0)
    || kind === "episode" && (!Number.isSafeInteger(episode) || episode <= 0)) {
    fail(400, "Selecciona una temporada y, cuando corresponda, un episodio válidos.");
  }
  const key = process.env.TMDB_API_KEY || process.env.VITE_TMDB_API_KEY;
  const token = process.env.TMDB_READ_TOKEN || process.env.VITE_TMDB_READ_TOKEN;
  if (!key && !token) fail(503, "Falta configurar el catálogo en el servidor.");
  const path = part ? "/tv/" + seriesId + "/season/" + season + (kind === "episode" ? "/episode/" + episode : "")
    : "/" + kind + "/" + id;
  const [item, series] = await Promise.all([
    requestTitle(path, key, token),
    kind === "season" ? requestTitle("/tv/" + seriesId, key, token) : null,
  ]);
  if (item.id !== id || kind === "season" && (series.id !== seriesId || item.season_number !== season)
    || kind === "episode" && (item.season_number !== season || item.episode_number !== episode)) {
    fail(400, "El identificador no coincide con la temporada o el episodio seleccionado.");
  }
  return {
    kind, id, seriesId: part ? seriesId : null, season: part ? season : null,
    episode: kind === "episode" ? episode : null,
    title: kind === "season" ? (series.name || series.original_name) + " · " + (item.name || "Temporada " + season)
      : item.title || item.name,
    poster: item.poster_path || item.still_path || series?.poster_path || null,
    backdrop: item.backdrop_path || item.still_path || series?.backdrop_path || null,
    presentation: {
      release_date: item.release_date || item.first_air_date || item.air_date || "",
      vote_average: item.vote_average || 0,
      genre_ids: (item.genres || series?.genres)?.map(genre => genre.id) || [],
    },
  };
}
