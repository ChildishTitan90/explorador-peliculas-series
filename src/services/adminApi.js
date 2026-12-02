export async function createBackup(reason) {
  const response = await fetch("/api/admin/backups", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason }),
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "No se pudo crear el backup.");
  }
  return data.backup;
}

export async function listBackups() {
  const response = await fetch("/api/admin/backups", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "No se pudo consultar el historial de backups.");
  }
  return data.backups;
}
