import { useResource } from "../application/useResource";
import { usersRequest } from "../services/usersApi";

export default function RankedName({ username, name }) {
  const { data, error, loading } = useResource(signal => usersRequest("statistics", { params: { username, period: "year" }, signal }), [username]);
  const ranks = { Bronce: "bronze", Plata: "silver", Oro: "gold", Platino: "platinum" };
  const rank = data?.rank;
  const label = loading ? "Cargando rango anual" : error ? "Rango anual no disponible" : rank ? `Rango anual: ${rank}` : "Sin rango anual";
  return <h1 className={ranks[rank] ? "ranked-name rank-" + ranks[rank] : "ranked-name"} title={label} aria-label={`${name}. ${label}`}>{name}</h1>;
}
