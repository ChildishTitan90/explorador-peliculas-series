import { episodesHref, href } from "../presentation/moviePresentation";

export default function SeriesNavigation({ item, season }) {
  const onEpisodes = season !== undefined;
  return <nav className="chips series-navigation" aria-label="Secciones de la serie">
    <a className={onEpisodes ? "chip" : "chip active"} href={href(item)}
      aria-current={!onEpisodes ? "page" : undefined}>Resumen</a>
    <a className={onEpisodes ? "chip active" : "chip"} href={episodesHref(item.id, season)}
      aria-current={onEpisodes ? "page" : undefined}>Episodios</a>
  </nav>;
}
