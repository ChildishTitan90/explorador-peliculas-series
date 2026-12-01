import { useEffect, useRef, useState } from "react";
import { useResource } from "../application/useResource";
import { usersRequest } from "../services/usersApi";

export default function RankedAvatar({ username, name, avatarUrl }) {
  const { data, error, loading } = useResource(signal => usersRequest("statistics", { params: { username, period: "month" }, signal }), [username]);
  const frame = useRef(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => { const node = frame.current; if (!node) return; if (!("IntersectionObserver" in window)) { const timer = setTimeout(() => setVisible(true), 0); return () => clearTimeout(timer); } const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting)); observer.observe(node); return () => observer.disconnect(); }, []);
  const ranks = { Bronce: "bronze", Plata: "silver", Oro: "gold", Platino: "platinum" };
  const rank = data?.rank;
  const label = loading ? "Cargando rango mensual" : error ? "Rango mensual no disponible" : rank ? `Rango mensual: ${rank}` : "Sin rango mensual";
  return <div ref={frame} data-visible={visible} className={"ranked-avatar" + (ranks[rank] ? " rank-" + ranks[rank] : "")} tabIndex={0} aria-label={label}>
    {avatarUrl ? <img className="social-avatar large" src={avatarUrl} alt="" /> : <span className="social-avatar large" aria-hidden="true">{name?.[0] || "?"}</span>}
    {rank === "Platino" && <span className="rank-sparkles" aria-hidden="true"><i /><i /><i /><i /></span>}
    <span className="ranked-avatar-tooltip" role="tooltip">{label}</span>
  </div>;
}
