import { useId, useState } from "react";
import { useAccount } from "../application/AccountContext";
import RatingEditor from "../social/RatingEditor";

function RatingForm({ item, account, heading }) {
  const mine = account.entries.find(entry => entry.item.media_type === item.media_type
    && entry.item.id === item.id && entry.score !== null);
  return <RatingEditor key={mine ? mine.score + ":" + mine.review + ":" + mine.spoiler : "new"}
    mine={mine} heading={heading}
    onSave={rating => { account.saveRating(item, rating); return true; }}
    onDelete={() => { account.removeRating(item); return true; }} />;
}

export default function MyRatingPanel({
  item,
  heading,
  prompt = "Calificar y añadir una crítica…",
  editPrompt = "Editar mi calificación y crítica…",
  initiallyExpanded = false,
}) {
  const account = useAccount();
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const editorId = useId();
  const mine = account.entries.find(entry => entry.item.media_type === item.media_type
    && entry.item.id === item.id && entry.score !== null);

  return <div className="social-ratings compact-ratings">
    <div className="review-composer-entry">
      {account.user && <span className="review-composer-avatar" aria-hidden="true">
        {account.profile?.avatar_url
          ? <img src={account.profile.avatar_url} alt="" />
          : account.user.display_name?.[0] || "?"}
      </span>}
      {!account.user ? <a className="review-composer-prompt" href="#/acceso">Inicia sesión para calificar y escribir una crítica</a>
        : account.loading ? <p role="status">Cargando tu calificación…</p>
          : account.error ? <p role="alert">{account.error}</p>
            : <button className="review-composer-prompt" type="button" aria-expanded={expanded}
              aria-controls={editorId} onClick={() => setExpanded(value => !value)}>
              <span>{expanded ? "Cerrar editor" : mine ? editPrompt : prompt}</span>
              {mine && <small>★ {mine.score.toLocaleString("es-MX")} / 5</small>}
            </button>}
    </div>
    {account.user && !account.loading && !account.error && <div id={editorId} hidden={!expanded} className="review-composer-editor">
      <RatingForm item={item} account={account} heading={heading} />
    </div>}
  </div>;
}
