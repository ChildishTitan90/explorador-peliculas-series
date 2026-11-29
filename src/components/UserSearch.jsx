import { useEffect, useState } from "react";
import { useResource } from "../application/useResource";
import { usersRequest } from "../services/usersApi";

export default function UserSearch() {
  const [query, setQuery] = useState("");
  const [settled, setSettled] = useState("");
  const normalized = query.trim();
  useEffect(() => {
    const timer = setTimeout(() => setSettled(normalized), 300);
    return () => clearTimeout(timer);
  }, [normalized]);
  const resource = useResource(signal => settled.replace(/^@/, "").length < 2
    ? Promise.resolve({ users: [] })
    : usersRequest("search", { params: { q: settled }, signal }), [settled]);
  const ready = settled.replace(/^@/, "").length >= 2;
  const pending = normalized !== settled || resource.loading;
  return <section className="user-search" aria-labelledby="user-search-heading">
    <h2 id="user-search-heading">Encuentra personas</h2>
    <label htmlFor="user-search-input">Nombre visible o @usuario</label>
    <input id="user-search-input" type="search" maxLength={61} autoComplete="off"
      value={query} onChange={event => setQuery(event.target.value)}
      placeholder="Busca una cuenta" aria-describedby="user-search-hint" />
    <p id="user-search-hint" className="social-caption">Escribe al menos dos caracteres. Se muestran hasta 20 cuentas registradas.</p>
    <div aria-live="polite" aria-busy={pending && Boolean(normalized)}>
      {normalized && pending ? <p role="status">Buscando personas…</p> : ready && resource.error ?
        <p role="alert">{resource.error} <button className="button glass" onClick={resource.retry}>Reintentar</button></p> :
        ready && <>{!resource.data?.users.length ? <p>No encontramos cuentas con ese nombre o usuario.</p> :
          <ul className="registered-users">{resource.data.users.map(person => <li key={person.id}>
            <a className="person-link" href={"#/perfil/" + person.username}>
              <span className="social-avatar" aria-hidden="true">{person.display_name[0]}</span>
              <span>{person.display_name}<small>@{person.username}</small></span>
            </a>
          </li>)}</ul>}</>}
    </div>
  </section>;
}
