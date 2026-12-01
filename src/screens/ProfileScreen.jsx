import RankedName from "../components/RankedName";
import RankedAvatar from "../components/RankedAvatar";
import { useState } from "react";
import { useAccount } from "../application/AccountContext";
import { useResource } from "../application/useResource";
import { usersRequest } from "../services/usersApi";
import { Status } from "../components/ui";
import AccountHistory from "../components/AccountHistory";
import MonthlyStatistics from "../components/MonthlyStatistics";
import TogetherCandidates from "../components/TogetherCandidates";
import { imageUrl } from "../services/interfaceApi";

import { keyOf } from "../presentation/moviePresentation";
import "../social/social.css";

export default function ProfileScreen({ username, planStore }) {
  const account = useAccount();
  const resource = useResource(signal => usersRequest("profile", { params: { username }, signal }), [username, account.user?.id]);
  const [section, setSection] = useState("history");
  const [saving, setSaving] = useState(false);
  function toggleWatchlist(item, saved) { account.setList("quiero-ver", item, !saved); }
  const [error, setError] = useState("");
  const profile = resource.data;
  async function follow() {
    setSaving(true);
    setError("");
    try {
      await usersRequest("follow", { body: { username, enabled: !profile.isFollowing, userId: account.user.id } });
      account.refresh();
      resource.retry();
    } catch (failure) { setError(failure.message); }
    finally { setSaving(false); }
  }
  return <section className="social-profile">
    <a href="#/actividad">Volver a Actividad</a>
    <Status resource={resource}>
      {profile && <>
        <header className="profile-heading">
          <RankedAvatar username={profile.user.username} name={profile.user.display_name} avatarUrl={profile.user.avatar_url} />
          <div className="profile-info">
            <div className="profile-name"><RankedName username={profile.user.username} name={profile.user.display_name} />
              {profile.isOwner ? <a className="button glass" href="#/cuenta">Mi cuenta</a> : account.user ?
                <button className="button glass" aria-pressed={profile.isFollowing} disabled={saving} onClick={follow}>
                  {saving ? "Guardando…" : profile.isFollowing ? "Dejar de seguir" : "Seguir"}
                </button> : null}
            </div>
            <div className="profile-stats">
              <a href={"#/personas/" + username + "/seguidores"}><strong>{profile.followers}</strong><span>Seguidores</span></a>
              <a href={"#/personas/" + username + "/seguidos"}><strong>{profile.following}</strong><span>Siguiendo</span></a>
              {profile.stats && <>
                <div><strong>{profile.stats.movies_watched}</strong><span>Películas vistas</span></div>
                <div><strong>{profile.stats.episodes_watched}</strong><span>Episodios vistos</span></div>
                <div><strong>{profile.stats.average_score == null ? "—" : Number(profile.stats.average_score).toFixed(1)}</strong><span>Promedio / 5</span></div>
              </>}
            </div>
            <p>@{profile.user.username}</p>
            {profile.user.bio && <p>{profile.user.bio}</p>}
            {error && <p role="alert">{error}</p>}
          </div>
        </header>
        <div className="chips profile-tabs" role="group" aria-label="Secciones del perfil">
          <button className={"chip" + (section === "history" ? " active" : "")} aria-pressed={section === "history"} onClick={() => setSection("history")}>Historial</button>
          <button className={"chip" + (section === "statistics" ? " active" : "")} aria-pressed={section === "statistics"} onClick={() => setSection("statistics")}>Estadísticas</button>
          <button className={"chip" + (section === "watchlist" ? " active" : "")} aria-pressed={section === "watchlist"} onClick={() => setSection("watchlist")}>Quiero ver</button>
          {!profile.isOwner && account.user && <button className={"chip plans-chip" + (section === "together" ? " active" : "")} aria-pressed={section === "together"} onClick={() => setSection("together")}>Qué ver juntos</button>}
        </div>
        {section === "watchlist" ? <>
          <h2>Quiero ver</h2>

          {!profile.watchlist?.length && <p className="empty">Todavía no hay títulos en Quiero ver.</p>}
          <div className="movie-grid">{(profile.watchlist || []).map(item => {
            const saved = account.saved["quiero-ver"].some(entry => keyOf(entry) === keyOf(item));
            return <article className="card together-title" key={keyOf(item)}>
              <a href={"#/" + (item.media_type === "tv" ? "serie/" : "pelicula/") + item.id}><img src={imageUrl(item.backdrop_path || item.poster_path)} alt="" />
                <div className="card-band"><h3>{item.title}</h3><p>{item.media_type === "tv" ? "Serie" : "Película"}</p></div></a>
              {account.user && !profile.isOwner && <button className="friend-add" aria-pressed={saved} onClick={() => toggleWatchlist(item, saved)}>{saved ? "✓ En mi lista" : "+ Quiero ver"}</button>}
            </article>;
          })}</div>
        </> : section === "together" ? <TogetherCandidates username={username} user={account.user} planStore={planStore} /> : section === "statistics" ? <MonthlyStatistics key={username} username={username} visitor={!profile.isOwner} displayName={profile.user.display_name} /> : <>
        <h2>Historial de títulos vistos</h2>
        {!profile.publicHistory && !profile.isOwner ? <p className="empty">Esta persona mantiene su historial privado.</p> : <>
          {!profile.publicHistory && <p>Tu historial es privado. Solo tú puedes verlo.</p>}
          {!profile.entries?.length && <p className="empty">Todavía no hay títulos vistos.</p>}
          <AccountHistory entries={profile.entries || []} own={profile.isOwner} />
        </>}
      </>}
        </>}
    </Status>
  </section>;
}
