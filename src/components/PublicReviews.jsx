import { useState } from "react";
import { useResource } from "../application/useResource";
import { usersRequest } from "../services/usersApi";

function Review({ review }) {
  const [show, setShow] = useState(false);
  return <article className="public-review">
    <div className="public-review-header"><a href={"#/perfil/" + review.username}>{review.display_name} <small>@{review.username}</small></a><strong>★ {Number(review.score)}/5</strong></div>
    {review.kind !== "movie" && <p className="public-review-episode">Temporada {review.season_number}{review.kind === "episode" ? " · Episodio " + review.episode_number : " · Calificación general"}</p>}
    {review.spoiler && !show ? <button className="spoiler-button" onClick={() => setShow(true)}>Contiene spoilers · Mostrar crítica</button> : <p className="public-review-text">{review.review}</p>}
  </article>;
}
export default function PublicReviews({ item, type, reviewId }) {
  const resource = useResource(signal => usersRequest("reviews", { params: { kind: type, id: item.id }, signal }), [type, item.id]);
  const reviews = resource.data?.reviews || [];
  const ordered = reviewId ? [...reviews].sort((a, b) => Number(b.id === reviewId) - Number(a.id === reviewId)) : reviews;
  return <section className="public-reviews" aria-labelledby="public-reviews-title"><h2 id="public-reviews-title">Críticas de la comunidad</h2>
    {resource.loading ? <p role="status">Cargando críticas…</p> : resource.error ? <p role="alert">{resource.error} <button className="button glass" onClick={resource.retry}>Reintentar</button></p> : !ordered.length ? <p>Todavía no hay críticas públicas.</p> : ordered.map(review => <Review key={review.id} review={review} />)}
  </section>;
}
