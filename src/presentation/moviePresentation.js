export const imageUrl = (path, size = "w780") =>
  path
    ? `https://image.tmdb.org/t/p/${size}${path}`
    : "/images/placeholder.svg";
export const NAV = [
  ["Inicio", "", "home"],
  ["Actividad", "actividad", "activity"],
  ["Películas", "peliculas", "film"],
  ["Series", "series", "tv"],
  ["Favoritos", "favoritos", "heart"],
];
export const GENRES = {
  28: "Acción",
  12: "Aventura",
  16: "Animación",
  35: "Comedia",
  80: "Crimen",
  99: "Documental",
  18: "Drama",
  10751: "Familia",
  14: "Fantasía",
  36: "Historia",
  27: "Terror",
  10402: "Música",
  9648: "Misterio",
  10749: "Romance",
  878: "Ciencia ficción",
  10765: "Ciencia ficción",
  10759: "Aventura",
  53: "Suspenso",
  10752: "Guerra",
  37: "Western",
};
export const keyOf = (item) => `${item.media_type}:${item.id}`;
export const year = (item) => item.release_date?.slice(0, 4) || "Sin fecha";
export const rating = (item) =>
  item.vote_average ? item.vote_average.toFixed(1) : "—";
export const genres = (item) =>
  item.genres?.map((g) => GENRES[g.id] || g.name).join(" · ") ||
  item.genre_ids
    ?.map((id) => GENRES[id])
    .filter(Boolean)
    .slice(0, 2)
    .join(" · ") ||
  (item.media_type === "tv" ? "Serie" : "Película");
export const backdrop = (item, size = "original") =>
  ({
    157336: "/images/interstellar-bg.jpg",
    438631: "/images/dune-bg.jpg",
    70523: "/images/dark.jpg",
  })[item.id] ||
  imageUrl(item.backdrop_path || item.poster_path, size);

export function episodesHref(seriesId, season, episode, reviewId) {
  const params = new URLSearchParams();
  if (season != null) params.set("temporada", season);
  if (episode != null) params.set("episodio", episode);
  if (reviewId) params.set("critica", reviewId);
  const query = params.toString();
  return `#/serie/${seriesId}/episodios${query ? "?" + query : ""}`;
}

export function href(item, reviewId) {
  if (item.media_type === "episode" || item.media_type === "season") {
    return episodesHref(item.seriesId, item.season, item.episode, reviewId);
  }
  const path = `#/${item.media_type === "tv" ? "serie" : "pelicula"}/${item.id}`;
  return reviewId ? path + "?critica=" + encodeURIComponent(reviewId) : path;
}
