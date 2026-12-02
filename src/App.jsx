import { useEffect, useRef, useState } from "react";
import { useAuth } from "./application/useAuth";
import AccessScreen from "./screens/AccessScreen";
import { AccountContext } from "./application/AccountContext";
import { useAccountData } from "./application/useAccountData";
import AccountScreen from "./screens/AccountScreen";
import CommunityScreen from "./screens/CommunityScreen";
import ProfileScreen from "./screens/ProfileScreen";
import PeopleScreen from "./screens/PeopleScreen";
import Icon from "./components/Icon";
import { Brand } from "./components/ui";
import { NAV } from "./presentation/moviePresentation";
import { Home, Catalog, Detail, Modal } from "./application/controllers";
import { useRealPlans, pendingPlan } from "./application/useRealPlans";
import { useAppController } from "./application/useAppController";
import CollectionScreen from "./screens/CollectionScreen";
import AdminScreen from "./screens/AdminScreen";
import "./App.css";
export default function App() {
  const auth = useAuth();
  const adminPreview = import.meta.env.DEV
    && new URLSearchParams(location.search).get("admin-preview") === "1";
  const [welcome, setWelcome] = useState(false);
  function showWelcome() {
    location.hash = "#/";
    setWelcome(true);
  }
  const account = useAccountData(auth.user);
  const planStore = useRealPlans(auth.user);
  const refreshAccount = account.refresh;
  const planNotification = auth.user && planStore.plans.some(plan => pendingPlan(plan, auth.user.id));
  const completedPlans = planStore.plans.filter(plan => plan.state === "complete").map(plan => plan.id).sort().join(",");
  const previousCompleted = useRef({ userId: null, plans: null });
  useEffect(() => {
    if (planStore.loading || planStore.error) return;
    const previous = previousCompleted.current;
    previousCompleted.current = { userId: auth.user?.id, plans: completedPlans };
    if (auth.user?.id && previous.userId === auth.user.id && previous.plans !== completedPlans) refreshAccount();
  }, [auth.user?.id, completedPlans, planStore.loading, planStore.error, refreshAccount]);
  const {
    route,
    saved,
    toggle,
    modal,
    setModal,
    storageError,
    page,
    query,
    detail,
    active,
  } = useAppController([], auth, account);
  const accessPage = ["acceso", "registro"].includes(page);
  return (
    <AccountContext.Provider value={account}>
    <div
      className={`app ${accessPage ? "access-page" : ""} ${detail ? "detail-page" : ""} ${["perfil", "personas", "actividad", "cuenta"].includes(page) ? "community-page" : ""}`}
    >
      <a
        className="skip-link"
        href="#contenido"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("contenido").focus();
        }}
      >
        Saltar al contenido
      </a>
      <header className="header">
        <Brand />
        <nav className="desktop-nav glass" aria-label="Navegación principal">
          {NAV.map(([label, slug]) => (
            <a
              key={slug}
              className={active === slug ? "active" : ""}
              aria-current={active === slug ? "page" : undefined}
              href={`#/${slug}`}
            >
              {label}
            </a>
          ))}
          {(auth.user?.is_admin || adminPreview) && (
            <a
              className={page === "administracion" ? "active admin-entry" : "admin-entry"}
              aria-current={page === "administracion" ? "page" : undefined}
              href="#/administracion"
            >
              Administración
            </a>
          )}
        </nav>
        <div className="social-nav-links">
          <a
            href="#/explorar"
            className="icon-button glass"
            aria-label="Buscar por título"
          >
            <Icon name="search" />
          </a>
          {!auth.user && <a href="#/acceso">Entrar</a>}
          {(auth.user?.is_admin || adminPreview) && <a className="admin-mobile-entry" href="#/administracion">Administración</a>}
          <a
            className="profile-entry"
            href={auth.user ? "#/cuenta" : "#/acceso"}
            aria-label={auth.user ? (planNotification ? "Ver mi cuenta, tienes planes pendientes" : "Ver mi cuenta") : "Iniciar sesión"}
          >
            {auth.user ? auth.user.display_name[0] : <Icon name="user" />}
            {planNotification && <span className="plan-notification-dot" aria-hidden="true" />}
          </a>
        </div>
      </header>
      <main id="contenido" tabIndex="-1">
        {page === "administracion" ? auth.loading && !adminPreview ? <p className="status" role="status">Comprobando tu sesión…</p> : auth.user?.is_admin || adminPreview ? <AdminScreen /> : (
          <section className="admin-access-denied">
            <h1>Acceso restringido</h1>
            <p>Esta sección está disponible únicamente para el administrador.</p>
            <a className="button light" href={auth.user ? "#/" : "#/acceso"}>{auth.user ? "Volver al inicio" : "Iniciar sesión"}</a>
          </section>
        ) : page === "actividad" ? <CommunityScreen /> : page === "cuenta" ? <AccountScreen key={auth.user?.id} logout={auth.logout} planStore={planStore} /> : accessPage ? <AccessScreen key={page} auth={auth} register={page === "registro"} onLogin={showWelcome} /> : page === "perfil" ? (
          <ProfileScreen key={route.id + ":" + auth.user?.id} username={route.id} planStore={planStore} />
        ) : page === "personas" ? (
          <PeopleScreen key={route.id + ":" + route.section} username={route.id} section={route.section} />
        ) : !page ? (
          <Home {...{ saved, toggle }} />
        ) : ["explorar", "peliculas", "series"].includes(page) ? (
          <Catalog
            key={`${page}:${query}`}
            {...{ page, query, saved, toggle }}
          />
        ) : ["favoritos", "quiero-ver", "ya-vi"].includes(page) ? (
          <CollectionScreen {...{ page, saved, toggle }} account={account} />
        ) : detail && /^\d+$/.test(route.id) ? (
          <Detail
            key={`${page}:${route.id}`}
            type={page === "serie" ? "tv" : "movie"}
            reviewId={route.reviewId}
            id={route.id}
            {...{ saved, toggle }}
            openModal={(kind, item) => setModal({ kind, item })}
          />
        ) : (
          <div className="empty">
            <h1>Esta historia no está aquí.</h1>
            <a className="button light" href="#/">
              Volver al inicio
            </a>
          </div>
        )}
      </main>
      {welcome && auth.user && !page && (
        <dialog className="welcome-dialog" aria-labelledby="welcome-title"
          ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal(); }}
          onClose={() => setWelcome(false)}>
          <h2 id="welcome-title">Hola, {auth.user.display_name}</h2>
          <form method="dialog">
            <button className="button light">Empezar</button>
          </form>
        </dialog>
      )}
      {account.notice && <p className="save-notice" role="alert">No se pudo guardar. {account.notice}</p>}
      {account.error && <p className="storage-warning" role="alert">{account.error} <button onClick={() => location.reload()}>Volver a cargar</button></p>}
      {storageError && (
        <p className="storage-warning" role="status">
          El navegador no pudo guardar tu colección. Los cambios durarán durante
          esta visita.
        </p>
      )}
      <footer>
        <Brand />
        <span>Historias que se quedan contigo.</span>
        <a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer">
          Datos de TMDb
        </a>
        <small>
          Este producto utiliza la API de TMDb, pero TMDb no lo respalda ni
          certifica.
        </small>
      </footer>
      <nav className="mobile-nav glass" aria-label="Navegación móvil">
        {NAV.map(([label, slug, icon]) => (
          <a
            key={slug}
            className={active === slug ? "active" : ""}
            aria-current={active === slug ? "page" : undefined}
            href={`#/${slug}`}
          >
            <Icon name={icon} />
            <span>{label}</span>
          </a>
        ))}
      </nav>
      {modal && <Modal modal={modal} close={() => setModal(null)} />}
    </div>
    </AccountContext.Provider>
  );
}
