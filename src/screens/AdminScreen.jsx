import { useState } from "react";
import { createBackup } from "../services/adminApi";
import "./AdminScreen.css";

export default function AdminScreen() {
  const [reason, setReason] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function submitBackup(event) {
    event.preventDefault();
    setCreating(true);
    setError("");
    setSuccess("");
    try {
      const backup = await createBackup(reason);
      const createdAt = new Intl.DateTimeFormat("es-MX", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(backup.created_at));
      const completenessNote = backup.partial
        ? ` Backup parcial: se copiaron las filas visibles; RLS puede ocultar otras. Se omitieron datos de ${backup.excluded_table_count} tablas sin permiso de lectura.`
        : "";
      setSuccess(`Backup creado el ${createdAt} por ${backup.created_by_display_name}.${completenessNote}`);
      setReason("");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setCreating(false);
    }
  }

  return (
    <section className="admin-screen">
      <header className="admin-heading">
        <p className="eyebrow">Administración</p>
        <h1>Control de administrador</h1>
        <p>Gestiona las copias de seguridad de la base de datos.</p>
      </header>
      <div className="admin-actions">
        <article className="admin-action-card">
          <h2>Crear backup de la base de datos</h2>
          <p>Se guardará una copia privada de PostgreSQL junto con su registro de auditoría.</p>
          <form className="admin-backup-form" onSubmit={submitBackup}>
            <label htmlFor="backup-reason">Razón del backup</label>
            <textarea
              id="backup-reason"
              maxLength={500}
              required
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Ej. Respaldo previo a una actualización"
            />
            <small>{reason.length}/500 caracteres</small>
            {error && <p className="admin-backup-error" role="alert">{error}</p>}
            {success && <p className="admin-backup-success" role="status">{success}</p>}
            <button className="button light" type="submit" disabled={creating || !reason.trim()}>
              {creating ? "Creando backup…" : "Crear backup"}
            </button>
          </form>
        </article>
        <article className="admin-action-card">
          <h2>Backups realizados</h2>
          <p>Consulta la lista y la fecha de las copias de seguridad existentes.</p>
          <button className="button light" type="button" disabled>
            Revisar backups
          </button>
          <span className="admin-coming-soon">Próximamente</span>
        </article>
      </div>
      <p className="admin-inactive-note" role="status">
        El historial de backups estará disponible próximamente.
      </p>
      <a className="admin-home-link" href="#/">Volver a Cinepollis</a>
    </section>
  );
}
