import { useEffect, useState } from "react";
import { authRequest } from "../services/authApi";
import Captcha from "../components/Captcha";
import { fetchPopularMovies, imageUrl } from "../services/interfaceApi";
import "./AccessScreen.css";

function MovieArtwork() {
  const [movie, setMovie] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    fetchPopularMovies(1 + Math.floor(Math.random() * 5), controller.signal)
      .then((items) => {
        const options = items.filter((item) => item.backdrop_path);
        if (options.length) setMovie(options[Math.floor(Math.random() * options.length)]);
      }).catch(() => {});
    return () => controller.abort();
  }, []);
  return <figure className="access-art">{movie && <>
    <img src={imageUrl(movie.backdrop_path, "w1280")} alt="" onError={() => setMovie(null)} />
    <figcaption>{movie.title}</figcaption>
  </>}</figure>;
}

export default function AccessScreen({ auth, register }) {
  const mode = register ? "register" : "login";
  const [visible, setVisible] = useState(false);
  const [config, setConfig] = useState(null);
  const [captchaToken, setCaptchaToken] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    authRequest("config").then((data) => {
      if (active) setConfig(data);
    }).catch((failure) => {
      if (active) setError(failure.message);
    });
    return () => { active = false; };
  }, []);
  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (mode === "register") {
        const data = await authRequest("register", { ...body, captchaToken });
        setMessage(data.message);

      } else {
        await auth.login({ ...body, captchaToken });
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
      setCaptchaToken("");
      setAttempt((value) => value + 1);
    }
  }
  async function logout() {
    setBusy(true);
    setError("");
    try { await auth.logout(); } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  if (auth.loading) return <p className="status" role="status">Comprobando tu sesión…</p>;
  if (auth.user) return (
    <section className="access-scene"><div className="access-panel">
      <h1>Hola, {auth.user.display_name}</h1>
      <p>@{auth.user.username}</p>
      <p>Tu sesión está abierta.</p>
      <p><a href="#/cuenta">Ver mis listas y calificaciones</a></p>
      <button className="button light" disabled={busy} onClick={logout}>Cerrar sesión</button>
      {error && <p role="alert">{error}</p>}
    </div></section>
  );
  return <section className="access-scene"><div className="access-card"><MovieArtwork />
    <div className="access-panel">
      <h1>{register ? "Crear cuenta" : "Iniciar sesión"}</h1>
      {message ? <><p role="status">{message}</p><a className="button light" href="#/acceso">Iniciar sesión</a></> : <>
        <form onSubmit={submit}>
          {register && <>
            <label>Nombre visible<input name="displayName" autoComplete="name" maxLength={60} required /></label>
            <label>Usuario<input name="username" autoComplete="username" pattern="[a-z0-9_]{3,24}" aria-describedby="username-help" required />
              <small id="username-help">De 3 a 24 letras minúsculas, números o guiones bajos.</small></label>
          </>}
          <label>Correo electrónico<input type="email" name="email" autoComplete="email" placeholder="tu@correo.com" required /></label>
          <label htmlFor="access-password">Contraseña</label>
          <div className="access-password"><input id="access-password" type={visible ? "text" : "password"} name="password" minLength={register ? 12 : 1} maxLength={128}
            autoComplete={register ? "new-password" : "current-password"} required />
            <button type="button" aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"} onClick={() => setVisible(!visible)}>{visible ? "Ocultar" : "Mostrar"}</button></div>
          {register && <small>Usa al menos 12 caracteres.</small>}
          {auth.notice && <p role="status">{auth.notice}</p>}
          {config && <Captcha key={attempt} siteKey={config.siteKey} action={mode} onToken={setCaptchaToken} onError={setError} />}
          {config?.testing && <small>CAPTCHA de prueba local.</small>}
          {error && <p role="alert">{error}</p>}
          <button className="button light" disabled={busy || !captchaToken}>{busy ? "Un momento…" : register ? "Crear cuenta" : "Entrar"}</button>
        </form>
        <p>{register ? "¿Ya tienes cuenta?" : "¿Primera vez en Cinepollis?"} <a href={register ? "#/acceso" : "#/registro"}>{register ? "Inicia sesión" : "Crea una cuenta"}</a></p>
        <a className="access-guest" href="#/">Continuar como visitante →</a>
      </>}
    </div>
    </div>
  </section>;
}
