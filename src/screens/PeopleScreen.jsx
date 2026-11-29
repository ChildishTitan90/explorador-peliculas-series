import { useState } from "react";
import { useResource } from "../application/useResource";
import { usersRequest } from "../services/usersApi";
import { Status } from "../components/ui";
import "../social/social.css";

export default function PeopleScreen({ username, section }) {
  const [offsets, setOffsets] = useState([0]);
  const followers = section === "seguidores";
  const valid = followers || section === "seguidos";
  const offset = offsets.at(-1);
  const resource = useResource(signal => valid
    ? usersRequest(followers ? "followers" : "following", { params: { username, offset }, signal })
    : Promise.reject(new Error("Esta lista no existe.")), [username, section, offset]);
  return <section className="social-profile">
    <a href={"#/perfil/" + username}>Volver al perfil</a>
    <h1>{followers ? "Seguidores" : "Siguiendo"} · @{username}</h1>
    <Status resource={resource}>
      <ul className="registered-users">{resource.data?.users.map(person => <li key={person.id}>
        <a className="person-link" href={"#/perfil/" + person.username}>
          <span className="social-avatar" aria-hidden="true">{person.display_name[0]}</span>
          <span>{person.display_name}<small>@{person.username}</small></span>
        </a>
      </li>)}</ul>
      {!resource.data?.users.length && <p className="empty">Todavía no hay personas en esta lista.</p>}
      <div className="actions">
        {offsets.length > 1 && <button className="button glass" onClick={() => setOffsets(old => old.slice(0, -1))}>Anterior</button>}
        {resource.data?.nextOffset != null && <button className="button glass" onClick={() => setOffsets(old => [...old, resource.data.nextOffset])}>Siguiente</button>}
      </div>
    </Status>
  </section>;
}
