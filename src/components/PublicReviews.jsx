import { useState } from "react";
import { useAccount } from "../application/AccountContext";
import { useResource } from "../application/useResource";
import { usersRequest } from "../services/usersApi";

function Review({ review }) {
  const [show, setShow] = useState(false);
  return <article className="public-review">
    <div className="public-review-header"><a href={"#/perfil/" + review.username}>{review.display_name} <small>@{review.username}</small></a><strong>★ {Number(review.score)}/5</strong></div>
    {["season", "episode"].includes(review.kind) && <p className="public-review-episode">Temporada {review.season_number}{review.kind === "episode" ? " · Episodio " + review.episode_number : " · Calificación general"}</p>}
    {review.spoiler && !show ? <button className="spoiler-button" onClick={() => setShow(true)}>Contiene spoilers · Mostrar crítica</button> : <p className="public-review-text">{review.review}</p>}
  </article>;
}
export default function PublicReviews({ item, type, reviewId, children }) {
  const account = useAccount();
  const ownReviews = JSON.stringify((account?.confirmedEntries || [])
    .filter(({ item: rated }) => (rated.media_type === type && rated.id === item.id)
      || (type === "tv" && rated.seriesId === item.id))
    .map(entry => [entry.id, entry.score, entry.review, entry.spoiler]));
  const resource = useResource(signal => usersRequest("reviews", { params: { kind: type, id: item.id }, signal }), [type, item.id, account?.user?.id, account?.profile?.public_history, ownReviews]);
  const publicOwn = account.user && account.profile?.public_history;
  const currentOwn = publicOwn ? account.entries.filter(({ item: rated, score, review }) =>
    score !== null && review?.trim() && ((rated.media_type === type && rated.id === item.id)
      || (type === "tv" && rated.seriesId === item.id))).map(entry => ({
        id: entry.id, username: account.user.username, display_name: account.user.display_name,
        score: entry.score, review: entry.review, spoiler: entry.spoiler,
        kind: entry.item.media_type, tmdb_id: entry.item.id,
        season_number: entry.item.season, episode_number: entry.item.episode,
      })) : [];
  const remote = resource.data?.reviews || [];
  const reviews = account.user
    ? [...currentOwn, ...remote.filter(review => review.username !== account.user.username)]
    : remote;
  const ordered = reviewId ? [...reviews].sort((a, b) => Number(b.id === reviewId) - Number(a.id === reviewId)) : reviews;
  return <section className="public-reviews" aria-labelledby="public-reviews-title"><h2 id="public-reviews-title">Críticas de la comunidad</h2>
    {children}
    {resource.loading && !ordered.length ? <p role="status">Cargando críticas…</p> : resource.error && !ordered.length ? <p role="alert">{resource.error} <button className="button glass" onClick={resource.retry}>Reintentar</button></p> : !ordered.length ? <p>Todavía no hay críticas públicas.</p> : ordered.map(review => <Review key={`${review.id}:${review.spoiler}:${review.review}`} review={review} />)}
  </section>;
}
