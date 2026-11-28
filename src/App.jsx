import { useState } from "react";
import { useAuth } from "./application/useAuth";
import AccessScreen from "./screens/AccessScreen";
import { AccountContext } from "./application/AccountContext";
import { useAccountData } from "./application/useAccountData";
import AccountScreen from "./screens/AccountScreen";
import CommunityScreen from "./screens/CommunityScreen";
import SocialViews from "./social/SocialViews";
import Icon from "./components/Icon";
import { Brand } from "./components/ui";
import { NAV } from "./presentation/moviePresentation";
import { Home, Catalog, Detail, Modal } from "./application/controllers";
import { useSharedPlans, needsPlanResponse } from "./application/useSharedPlans";
import { useAppController } from "./application/useAppController";
import CollectionScreen from "./screens/CollectionScreen";
import "./App.css";
export default function App() {
  const auth = useAuth();
  const [welcome, setWelcome] = useState(false);
  function showWelcome() {
    location.hash = "#/actividad";
    setWelcome(true);
  }
  const account = useAccountData(auth.user);
  const [following, setFollowing] = useState(["ana"]);
  const planStore = useSharedPlans();
  const pendingPlans = planStore.plans.some((p) => needsPlanResponse(p, "pablo"));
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
  } = useAppController(planStore.plans, auth, account);
  const accessPage = ["acceso", "registro"].includes(page);
  return (
    <AccountContext.Provider value={account}>
    <div
      className={`app ${accessPage ? "access-page" : ""} ${detail ? "detail-page" : ""} ${["perfil", "actividad", "cuenta"].includes(page) ? "community-page" : ""}`}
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
          <a
            className="profile-entry"
            href={auth.user ? "#/cuenta" : "#/perfil/pablo"}
            aria-label={auth.user ? "Ver mi cuenta" : pendingPlans ? "Ver perfil de demostración, planes pendientes" : "Ver perfil de demostración"}
          >
            {auth.user ? auth.user.display_name[0] : "P"}{!auth.user && pendingPlans && <span className="plan-notification-dot" aria-hidden="true" />}
          </a>
        </div>
      </header>
      <main id="contenido" tabIndex="-1">
        {page === "actividad" ? <CommunityScreen /> : page === "cuenta" ? <AccountScreen key={auth.user?.id} logout={auth.logout} /> : accessPage ? <AccessScreen key={page} auth={auth} register={page === "registro"} onLogin={showWelcome} /> : ["perfil", "personas"].includes(page) ? (
          <SocialViews
            key={`${page}:${route.id}`}
            planStore={planStore}
            page={page}
            following={following}
            setFollowing={setFollowing}
            saved={saved}
            toggle={toggle}
            username={route.id}
            scope={page === "personas" ? route.section : route.id}
          />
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
      {welcome && auth.user && page === "actividad" && (
        <dialog className="welcome-dialog" aria-labelledby="welcome-title"
          ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal(); }}
          onClose={() => setWelcome(false)}>
          <h2 id="welcome-title">Hola, {auth.user.display_name}</h2>
          <form method="dialog">
            <button className="button light" onClick={() => { location.hash = "#/"; }}>Empezar</button>
          </form>
        </dialog>
      )}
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
