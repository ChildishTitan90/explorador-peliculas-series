import { useState } from "react";
import { useResource } from "../application/useResource";
import { usersRequest } from "../services/usersApi";
import { imageUrl } from "../services/interfaceApi";
import "./MonthlyStatistics.css";

const monthlyRanks = [
  { name: "Bronce", threshold: 5 }, { name: "Plata", threshold: 10 },
  { name: "Oro", threshold: 18 }, { name: "Platino", threshold: 25 },
];
const annualRanks = [
  { name: "Bronce", threshold: 60 }, { name: "Plata", threshold: 120 },
  { name: "Oro", threshold: 210 }, { name: "Platino", threshold: 300 },
];
const monthNames = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const weekdayNames = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const dayDate = (value) => new Date(value + "T12:00:00Z");
const iso = (date) => date.toISOString().slice(0, 10);

function previousOrNext(start, period, direction) {
  const date = dayDate(start);
  if (period === "week") date.setUTCDate(date.getUTCDate() + direction * 7);
  if (period === "month") date.setUTCMonth(date.getUTCMonth() + direction);
  if (period === "year") date.setUTCFullYear(date.getUTCFullYear() + direction);
  return iso(date);
}

function periodLabel(period, start) {
  const date = dayDate(start);
  if (period === "year") return String(date.getUTCFullYear());
  if (period === "month") return monthNames[date.getUTCMonth()] + " " + date.getUTCFullYear();
  const end = dayDate(start);
  end.setUTCDate(end.getUTCDate() + 6);
  const format = (value) => new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", timeZone: "UTC" }).format(value);
  const startYear = date.getUTCFullYear() !== end.getUTCFullYear() ? " " + date.getUTCFullYear() : "";
  return format(date) + startYear + " – " + format(end) + " " + end.getUTCFullYear();
}

function createBars(period, start, end, buckets) {
  const counts = new Map(buckets.map((bucket) => [bucket.date, Number(bucket.count)]));
  const begin = dayDate(start);
  if (period === "year") return monthNames.map((name, index) => {
    let count = 0;
    for (const [date, value] of counts) if (Number(date.slice(5, 7)) === index + 1) count += value;
    return { label: name.slice(0, 3), name, count };
  });
  const result = [];
  const cursor = new Date(begin);
  const finish = dayDate(end);
  while (cursor < finish) {
    const groupStart = new Date(cursor);
    let count = 0;
    do {
      count += counts.get(iso(cursor)) || 0;
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    } while (period === "month" && cursor < finish && cursor.getUTCDay() !== 1);
    if (period === "week") {
      const name = weekdayNames[groupStart.getUTCDay()];
      result.push({ label: name.slice(0, 2), name: name + " " + groupStart.getUTCDate(), count });
    } else {
      const last = new Date(cursor);
      last.setUTCDate(last.getUTCDate() - 1);
      result.push({ label: String(result.length + 1), name: "Del " + groupStart.getUTCDate() + " al " + last.getUTCDate(), count });
    }
  }
  return result;
}

function PeriodChart({ period, bars }) {
  const maximum = Math.max(...bars.map((bar) => bar.count), 1);
  const title = period === "week" ? "Tu semana día a día" : period === "month" ? "Tu mes semana a semana" : "Tu año mes a mes";
  return <section className="period-chart" aria-label={title}>
    <p className="monthly-eyebrow">TU ACTIVIDAD</p><h3>{title}</h3>
    <p>Películas vistas en cada período</p>
    <div className="period-chart-bars">
      {bars.map((bar) => <div className="period-chart-column" key={bar.name} aria-label={bar.name + ": " + bar.count + (bar.count === 1 ? " película" : " películas")}>
        <span className="period-chart-count">{bar.count}</span>
        <span className="period-chart-track" aria-hidden="true"><span style={{ height: (bar.count / maximum * 100) + "%" }} /></span>
        <span className="period-chart-label" title={bar.name}>{bar.label}</span>
      </div>)}
    </div>
  </section>;
}

function History({ items, visible }) {
  return <>
    <div className="monthly-history-heading"><div><p className="monthly-eyebrow">HISTORIAL</p><h3>Historias vistas</h3></div></div>
    {!visible ? <p className="monthly-private">El historial de este perfil es privado.</p> :
      !items.length ? <p className="monthly-private">No hay películas vistas en este período.</p> :
      <div className="monthly-history">{items.map((item) => {
        const date = dayDate(item.date);
        return <article className="monthly-history-item" key={item.date + ":" + item.tmdbId}>
          <div className="monthly-date"><strong>{date.getUTCDate()}</strong><span>{weekdayNames[date.getUTCDay()].toUpperCase()}</span></div>
          <img src={imageUrl(item.posterPath || item.backdropPath)} alt="" />
          <div className="monthly-film"><h4><a href={"#/pelicula/" + item.tmdbId}>{item.title}</a></h4>
            <p>{new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(date)}</p></div>
          <span className="monthly-seen">Vista</span>
        </article>;
      })}</div>}
  </>;
}

function RankedSummary({ data, period }) {
  const ranks = period === "month" ? monthlyRanks : annualRanks;
  const currentIndex = ranks.findIndex((rank) => rank.name === data.rank);
  const next = ranks[currentIndex + 1];
  const value = Number(data.total);
  return <div className="monthly-overview">
    <div className={"monthly-main" + (period === "year" ? " annual-main" : "")}>
      <div className="monthly-period"><span>RESUMEN {period === "month" ? "MENSUAL" : "ANUAL"}</span><strong>{periodLabel(period, data.start)}</strong></div>
      <div className="monthly-main-content">
        <div><strong className="monthly-count">{value}</strong><span className="monthly-count-label">películas vistas</span></div>
        <div className="monthly-rank-orbit" aria-label={"Rango " + (data.rank || "sin rango")}>
          <span className="monthly-rank-icon" aria-hidden="true">✦</span><span>RANGO</span><strong>{data.rank || "Sin rango"}</strong>
        </div>
      </div>
      {next ? <>
        <p className="monthly-progress-copy">A <strong>{next.threshold - value} películas</strong> de alcanzar {next.name}</p>
        <div className="monthly-progress" role="progressbar" aria-label={"Progreso hacia " + next.name} aria-valuemin="0" aria-valuemax={next.threshold} aria-valuenow={value}><span style={{ width: (value / next.threshold * 100) + "%" }} /></div>
        <div className="monthly-progress-labels"><span>{value} vistas</span><span>{next.threshold} para {next.name}</span></div>
      </> : <p className="monthly-progress-copy">Alcanzaste el rango más alto.</p>}
    </div>
    <div className="monthly-ranks">
      <p className="monthly-eyebrow">TU RECORRIDO</p><h3>Rangos del {period === "month" ? "mes" : "año"}</h3>
      <p>El rango se renueva cada {period === "month" ? "mes" : "enero"}.</p>
      <div className="monthly-rank-list">{ranks.map((rank) => <div key={rank.name} className={"monthly-rank-row" + (rank.name === data.rank ? " current" : "")}>
        <span className={"monthly-rank-medal rank-" + rank.name.toLowerCase()} aria-hidden="true">✦</span>
        <span><strong>{rank.name}</strong><small>{rank.threshold} películas</small></span>
        {rank.name === data.rank && <span className="monthly-current">Actual</span>}
      </div>)}</div>
    </div>
  </div>;
}

function Badges({ badges }) {
  return <>
    <div className="monthly-history-heading annual-badges-heading"><div><p className="monthly-eyebrow">TU COLECCIÓN</p><h3>Insignias de otros años</h3><p>El rango alcanzado al terminar cada año.</p></div></div>
    {!badges.length ? <p className="monthly-private">Aún no hay insignias de años anteriores.</p> :
      <div className="annual-badges">{badges.map((badge) => <article className={"annual-badge badge-" + badge.rank.toLowerCase()} key={badge.year}>
        <span className="annual-badge-year">{badge.year}</span><div className="annual-badge-emblem" aria-hidden="true">✦</div>
        <strong>{badge.rank}</strong><span>{badge.views} películas vistas</span>
      </article>)}</div>}
  </>;
}

export default function MonthlyStatistics({ username }) {
  const [period, setPeriod] = useState("month");
  const [date, setDate] = useState("");
  const resource = useResource((signal) => usersRequest("statistics", {
    params: { username, period, ...(date ? { date } : {}) }, signal,
  }), [username, period, date]);
  const data = resource.data;
  const labels = { week: "semana", month: "mes", year: "año" };
  function changePeriod(value) { setPeriod(value); setDate(""); }
  return <section className="monthly-stats" aria-labelledby="statistics-title">
    <div className="stats-period-switch" role="group" aria-label="Período de estadísticas">
      {Object.entries(labels).map(([key, label]) => <button key={key} className={period === key ? "active" : ""} aria-pressed={period === key} onClick={() => changePeriod(key)}>{label[0].toUpperCase() + label.slice(1)}</button>)}
    </div>
    <div className="monthly-heading"><div><p className="monthly-eyebrow">ACTIVIDAD</p><h2 id="statistics-title">Historias para recordar.</h2><p>Un vistazo a las películas de cada período.</p></div></div>
    {resource.loading && <p role="status">Cargando estadísticas…</p>}
    {resource.error && <p role="alert">{resource.error} <button className="button glass" onClick={resource.retry}>Reintentar</button></p>}
    {data && <>
      <div className="stats-navigation">
        <button className="button glass" aria-label={labels[period] + " anterior"} onClick={() => setDate(previousOrNext(data.start, period, -1))}>← Anterior</button>
        <strong>{periodLabel(period, data.start)}</strong>
        <button className="button glass" aria-label={labels[period] + " siguiente"} disabled={previousOrNext(data.start, period, 1) > data.today} onClick={() => setDate(previousOrNext(data.start, period, 1))}>Siguiente →</button>
      </div>
      {period === "week" ? <div className="monthly-main weekly-summary">
        <div className="monthly-period"><span>RESUMEN SEMANAL</span><strong>{periodLabel(period, data.start)}</strong></div>
        <div className="weekly-total"><strong className="monthly-count">{data.total}</strong><span className="monthly-count-label">películas vistas esta semana</span></div>
      </div> : <RankedSummary data={data} period={period} />}
      {data.historyVisible && <PeriodChart period={period} bars={createBars(period, data.start, data.end, data.buckets)} />}
      {period === "year" && <Badges badges={data.badges} />}
      <History items={data.history || []} visible={data.historyVisible} />
    </>}
  </section>;
}
