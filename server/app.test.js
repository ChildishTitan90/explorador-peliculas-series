import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import app from "./app.js";

let server;
let baseUrl;
const origin = "http://localhost:5173";
const previousOrigin = process.env.APP_ORIGIN;

before(async () => {
  process.env.APP_ORIGIN = origin;
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = "http://127.0.0.1:" + server.address().port;
});

after(async () => {
  try {
    if (server) await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
      server.closeIdleConnections();
    });
  } finally {
    if (previousOrigin === undefined) delete process.env.APP_ORIGIN;
    else process.env.APP_ORIGIN = previousOrigin;
  }
});

const cases = [
  ["salud", "GET", "/api/health", 200, { status: "ok" }],
  ["método de salud", "POST", "/api/health", 405, { error: "Método no permitido." }],
  ["sesión sin cookie", "GET", "/api/auth/me", 200, { user: null }],
  ["sesión con parámetros", "GET", "/api/auth/me?check=1", 200, { user: null }],
  ["cuenta protegida", "GET", "/api/account/entries", 401, { error: "Inicia sesión para guardar tus historias." }],
  ["método de actividad", "POST", "/api/activity", 405, { error: "Método no admitido." }],
  ["acción desconocida", "GET", "/api/auth/desconocida", 405, { error: "Método o ruta no admitidos." }],
  ["ruta desconocida", "GET", "/api/desconocida", 404, { error: "Ruta no encontrada." }],
  ["mayúsculas", "GET", "/API/health", 404, { error: "Ruta no encontrada." }],
  ["barra final", "GET", "/api/health/", 404, { error: "Ruta no encontrada." }],
];

for (const [name, method, path, status, body] of cases) {
  test("Express conserva la respuesta de " + name, async () => {
    const response = await fetch(baseUrl + path, { method });
    assert.equal(response.status, status);
    assert.match(response.headers.get("content-type"), /^application\/json/);
    assert.equal(response.headers.get("x-powered-by"), null);
    assert.deepEqual(await response.json(), body);
    if (path === "/api/health") assert.equal(response.headers.get("cache-control"), "no-store");
    if (path === "/api/health" && method === "POST") assert.equal(response.headers.get("allow"), "GET");
  });
}

test("Express conserva el rechazo de un origen no permitido", async () => {
  const response = await fetch(baseUrl + "/api/auth/login", {
    method: "POST",
    headers: { Origin: "https://origen-no-permitido.invalid", "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "Origen de solicitud no permitido." });
});

test("Express no permite registrar el correo reservado del administrador", async () => {
  const response = await fetch(baseUrl + "/api/auth/register", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      displayName: "Admin",
      username: "admin_test",
      email: "Admin@Cinepollis.com",
      password: "una-clave-de-prueba",
    }),
  });
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), {
    error: "No pudimos registrar esos datos. Prueba con otro correo o usuario.",
  });
});

test("Express protege el historial y la creación de backups y limita métodos", async () => {
  const history = await fetch(baseUrl + "/api/admin/backups", {
    headers: { Origin: origin },
  });
  assert.equal(history.status, 401);
  assert.deepEqual(await history.json(), { error: "Inicia sesión para revisar el historial de backups." });

  const method = await fetch(baseUrl + "/api/admin/backups", { method: "DELETE" });
  assert.equal(method.status, 405);
  assert.equal(method.headers.get("allow"), "GET, POST");

  const response = await fetch(baseUrl + "/api/admin/backups", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ reason: "Prueba de autorización" }),
  });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Inicia sesión para crear un backup." });
});

for (const [name, contentType, body, status, message] of [
  ["JSON inválido", "application/json", "{", 400, "Revisa los datos del formulario."],
  ["arreglo JSON", "application/json", "[]", 400, "Revisa los datos del formulario."],
  ["tipo de contenido", "text/plain", "{}", 415, "Envía los datos como JSON."],
]) {
  test("Express conserva la validación de " + name, async () => {
    const response = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": contentType },
      body,
    });
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error: message });
  });
}

test("Express conserva la expiración de la cookie al cerrar una sesión vacía", async () => {
  const response = await fetch(baseUrl + "/api/auth/logout", {
    method: "POST",
    headers: { Origin: origin },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.match(response.headers.get("set-cookie"), /cinepollis_session=;.*HttpOnly;.*Max-Age=0/);
});
