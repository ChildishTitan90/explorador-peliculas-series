import RankedName from "../components/RankedName";
import RankedAvatar from "../components/RankedAvatar";
import { useState } from "react";
import { useAccount } from "../application/AccountContext";
import AccountHistory from "../components/AccountHistory";
import MonthlyStatistics from "../components/MonthlyStatistics";
import SharedPlans from "../components/SharedPlans";
import { pendingPlan } from "../application/useRealPlans";
import "../social/social.css";

const lists = [
  ["rated", "Calificadas"],
  ["watched", "Vistas"],
  ["watchlist", "Quiero ver"],
  ["favorite", "Favoritos"],
  ["statistics", "Estadísticas"],
  ["plans", "Planes juntos"],
];

export default function AccountScreen({ logout, planStore }) {
  const { user, profile, entries, loading, error, setPrivacy, refresh: accountRefresh } = useAccount();
  const [privacySaving, setPrivacySaving] = useState(false);
  const [privacyNotice, setPrivacyNotice] = useState("");
  async function changePrivacy(event) {
    const enabled = event.target.checked;
    setPrivacySaving(true);
    setPrivacyNotice("");
    try {
      await setPrivacy(enabled);
      setPrivacyNotice(enabled ? "Tu historial ahora es público." : "Tu historial ahora es privado.");
    } catch (failure) { setPrivacyNotice(failure.message); }
    finally { setPrivacySaving(false); }
  }
  const [tab, setTab] = useState("rated");
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  async function endSession() {
    setLoggingOut(true);
    setLogoutError("");
    try {
      await logout();
      location.hash = "#/acceso";
    } catch (failure) {
      setLogoutError(failure.message);
      setLoggingOut(false);
    }
  }
  if (!user) return <section className="social-profile"><h1>Tu cuenta</h1><a href="#/acceso">Inicia sesión para ver tus historias.</a></section>;
  const visible = entries.filter(entry => tab === "rated" ? entry.score !== null
    : tab === "watched" ? Boolean(entry.watchedAt) : entry[tab]);
  const emptyMessages = {
    rated: "Todavía no tienes calificaciones guardadas.",
    watched: "Todavía no has marcado títulos como vistos.",
    watchlist: "Todavía no tienes títulos en Quiero ver.",
    favorite: "Todavía no tienes títulos en Favoritos.",
  };
  const stats = [
    ["Películas vistas", profile?.movies_watched], ["Episodios vistos", profile?.episodes_watched],
    ["Promedio / 5", profile?.average_score != null ? Number(profile.average_score).toFixed(1) : null],
    ["Seguidores", profile?.followers], ["Siguiendo", profile?.following],
  ];
  return <section className="social-profile">
    <header className="profile-heading">
      <RankedAvatar username={user.username} name={user.display_name} avatarUrl={profile?.avatar_url} />
      <div className="profile-info">
        <div className="profile-name"><RankedName username={user.username} name={user.display_name} /><a className="button glass" href="#/compras">Mis compras</a><a className="button glass" href="#/tarjetas">Mis tarjetas</a><button className="button glass" disabled={loggingOut} onClick={endSession}>Cerrar sesión</button></div>
        {logoutError && <p role="alert">{logoutError}</p>}
        <div className="profile-stats">{stats.map(([label,value]) => label === "Seguidores" || label === "Siguiendo" ? <a key={label} href={"#/personas/" + user.username + (label === "Seguidores" ? "/seguidores" : "/seguidos")}><strong>{value ?? "—"}</strong><span>{label}</span></a> : <div key={label}><strong>{value ?? "—"}</strong><span>{label}</span></div>)}</div>
        <p>@{user.username}</p>{profile?.bio && <p>{profile.bio}</p>}
      </div>
    </header>
    <section className="history-privacy" aria-labelledby="history-privacy-title">
      <h2 id="history-privacy-title">Privacidad de tu historial</h2>
      <label><input type="checkbox" checked={profile?.public_history ?? true} disabled={loading || Boolean(error) || privacySaving} onChange={changePrivacy} /> Historial público</label>
      <p>Al desactivarlo, otras personas no podrán consultar tus títulos vistos, calificaciones ni críticas. Tú conservarás el acceso.</p>
      <p role="status">{privacySaving ? "Guardando privacidad…" : privacyNotice}</p>
    </section>
    <div className="chips profile-tabs" role="group" aria-label="Filtrar títulos de tu cuenta">{lists.map(([key,label]) =>
      <button key={key} className={"chip" + (tab === key ? " active" : "")} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}{key === "plans" && planStore.plans.some(plan => pendingPlan(plan, user.id)) && <span className="plan-notification-dot" aria-label="Tienes respuestas pendientes" />}</button>)}</div>
    {tab === "statistics" ? <MonthlyStatistics username={user.username} /> : tab === "plans" ? <SharedPlans store={planStore} user={user} refreshAccount={accountRefresh} /> : <>
    {tab === "rated" && <p className="social-caption">Al eliminar una nota, el título sale de Calificadas y se conserva en Vistas.</p>}
    {tab === "watched" && <p className="social-caption">Títulos vistos, con o sin calificación.</p>}
    {loading && <p role="status">Cargando tu perfil…</p>}
    {!loading && !error && !visible.length && <p className="empty">{emptyMessages[tab]}</p>}
    <AccountHistory key={user.id + ":" + tab} entries={visible} own pageSize={3} />
    </>}
  </section>;
}
