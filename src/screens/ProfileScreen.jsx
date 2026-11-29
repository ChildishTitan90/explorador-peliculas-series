import { useState } from "react";
import { useAccount } from "../application/AccountContext";
import { useResource } from "../application/useResource";
import { usersRequest } from "../services/usersApi";
import { Status } from "../components/ui";
import AccountHistory from "../components/AccountHistory";
import "../social/social.css";

export default function ProfileScreen({ username }) {
  const account = useAccount();
  const resource = useResource(signal => usersRequest("profile", { params: { username }, signal }), [username, account.user?.id]);
  const [saving, setSaving] = useState(false);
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
          <span className="social-avatar large" style={{"--avatar-color":"#6575aa"}} aria-hidden="true">{profile.user.display_name[0]}</span>
          <div className="profile-info">
            <div className="profile-name"><h1>{profile.user.display_name}</h1>
              {profile.isOwner ? <a className="button glass" href="#/cuenta">Mi cuenta</a> : account.user ?
                <button className="button glass" aria-pressed={profile.isFollowing} disabled={saving} onClick={follow}>
                  {saving ? "Guardando…" : profile.isFollowing ? "Dejar de seguir" : "Seguir"}
                </button> : <a className="button glass" href="#/acceso">Entrar para seguir</a>}
            </div>
            <p>@{profile.user.username}</p>
            {profile.user.bio && <p>{profile.user.bio}</p>}
            <div className="profile-stats">
              <a href={"#/personas/" + username + "/seguidores"}><strong>{profile.followers}</strong><span>Seguidores</span></a>
              <a href={"#/personas/" + username + "/seguidos"}><strong>{profile.following}</strong><span>Siguiendo</span></a>
              {profile.stats && <>
                <div><strong>{profile.stats.movies_watched}</strong><span>Películas vistas</span></div>
                <div><strong>{profile.stats.episodes_watched}</strong><span>Episodios vistos</span></div>
                <div><strong>{profile.stats.average_score == null ? "—" : Number(profile.stats.average_score).toFixed(1)}</strong><span>Promedio / 5</span></div>
              </>}
            </div>
            {error && <p role="alert">{error}</p>}
          </div>
        </header>
        <h2>Historial de títulos vistos</h2>
        {!profile.publicHistory && !profile.isOwner ? <p className="empty">Esta persona mantiene su historial privado.</p> : <>
          {!profile.publicHistory && <p>Tu historial es privado. Solo tú puedes verlo.</p>}
          {!profile.entries?.length && <p className="empty">Todavía no hay títulos vistos.</p>}
          <AccountHistory entries={profile.entries || []} own={profile.isOwner} />
        </>}
      </>}
    </Status>
  </section>;
}
