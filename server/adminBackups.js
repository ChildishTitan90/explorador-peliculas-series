import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { Client } from "pg";
import { getPostgres } from "./databases.js";
import { currentUser, fail, originAllowed, readBody } from "./auth.js";

const bucketName = "cinepollis-backups";
const backupLockName = "cinepollis-admin-backup";
const auditSchema = "cinepollis_backup_control";
const sourceSchema = "cinepollis";
const backupTimeout = 15 * 60 * 1000;

export function backupReason(value) {
  if (typeof value !== "string" || !value.trim() || [...value.trim()].length > 500) {
    fail(400, "Escribe una razón para el backup (máximo 500 caracteres).");
  }
  return value.trim();
}

export function selectBackupSource(appDatabaseUrl, backupDatabaseUrl) {
  const configuredBackupUrl = backupDatabaseUrl?.trim();
  return {
    databaseUrl: configuredBackupUrl || appDatabaseUrl?.trim(),
    bestEffort: !configuredBackupUrl,
  };
}

export function samePostgresDatabase(firstUrl, secondUrl) {
  const first = new URL(firstUrl);
  const second = new URL(secondUrl);
  const projectReference = (connection) => {
    const hostMatch = connection.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/i);
    const userMatch = connection.username.match(/\.([a-z0-9]{20})$/i);
    return hostMatch?.[1] || userMatch?.[1] || null;
  };
  const firstProject = projectReference(first);
  const secondProject = projectReference(second);
  if (firstProject && secondProject) return firstProject === secondProject;
  return first.hostname === second.hostname
    && (first.port || "5432") === (second.port || "5432")
    && first.pathname === second.pathname;
}

export function isMissingBucketResponse(status, body) {
  return status === 404 || (status === 400 && body?.message === "Bucket not found");
}

function parseDatabaseUrl(databaseUrl, settingName) {
  let connection;
  try {
    connection = new URL(databaseUrl);
  } catch {
    fail(503, `${settingName} no es válida.`);
  }
  if (!["postgres:", "postgresql:"].includes(connection.protocol)
    || !connection.hostname || !connection.pathname.slice(1)
    || !connection.username || !connection.password) {
    fail(503, `${settingName} debe incluir host, base, usuario y contraseña PostgreSQL.`);
  }
  return connection;
}

function backupConfig() {
  if (process.env.VERCEL) {
    fail(503, "Crear backups requiere el worker local con pg_dump; todavía no está habilitado en Vercel.");
  }
  const source = selectBackupSource(process.env.DATABASE_URL, process.env.BACKUP_DATABASE_URL);
  const databaseUrl = source.databaseUrl;
  const destinationDatabaseUrl = process.env.BACKUP_DESTINATION_DATABASE_URL?.trim();
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!databaseUrl) {
    fail(503, "Falta configurar DATABASE_URL para leer la base de origen.");
  }
  if (!destinationDatabaseUrl) {
    fail(503, "Falta configurar BACKUP_DESTINATION_DATABASE_URL para restaurar el backup en Supabase.");
  }
  if (!supabaseUrl || !serviceKey) {
    fail(503, "Configura SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY para guardar el backup en Storage.");
  }
  try {
    const appDatabase = new URL(process.env.DATABASE_URL);
    const sourceDatabase = parseDatabaseUrl(
      databaseUrl,
      source.bestEffort ? "DATABASE_URL" : "BACKUP_DATABASE_URL",
    );
    if (appDatabase.protocol !== sourceDatabase.protocol
      || appDatabase.hostname !== sourceDatabase.hostname
      || (appDatabase.port || "5432") !== (sourceDatabase.port || "5432")
      || appDatabase.pathname !== sourceDatabase.pathname) {
      fail(503, "BACKUP_DATABASE_URL debe apuntar a la misma base PostgreSQL que DATABASE_URL.");
    }
    parseDatabaseUrl(destinationDatabaseUrl, "BACKUP_DESTINATION_DATABASE_URL");
    if (samePostgresDatabase(databaseUrl, destinationDatabaseUrl)) {
      fail(503, "BACKUP_DESTINATION_DATABASE_URL debe apuntar a un proyecto Supabase distinto del origen.");
    }
  } catch (error) {
    if (error.status) throw error;
    fail(503, "DATABASE_URL o alguna URL de backup no es válida.");
  }
  let baseUrl;
  try {
    baseUrl = new URL(supabaseUrl);
  } catch {
    fail(503, "SUPABASE_URL no es válida.");
  }
  if (!["https:", "http:"].includes(baseUrl.protocol)
    || (baseUrl.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(baseUrl.hostname))) {
    fail(503, "SUPABASE_URL debe usar HTTPS (HTTP solo se permite para Supabase local).");
  }
  return {
    databaseUrl,
    bestEffort: source.bestEffort,
    destinationDatabaseUrl,
    storageBaseUrl: baseUrl.origin,
    serviceKey,
  };
}

function postgresEnvironment(databaseUrl, tempDirectory, settingName) {
  const connection = parseDatabaseUrl(databaseUrl, settingName);
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(connection.hostname);
  const sslDisabled = process.env.DATABASE_SSL_MODE === "disable";
  if (sslDisabled && (!localHost || process.env.NODE_ENV === "production" || process.env.VERCEL)) {
    fail(503, "SSL solo puede desactivarse para una base local en desarrollo.");
  }
  const env = {
    ...process.env,
    PGHOST: connection.hostname,
    PGPORT: connection.port || "5432",
    PGUSER: decodeURIComponent(connection.username),
    PGPASSWORD: decodeURIComponent(connection.password),
    PGDATABASE: decodeURIComponent(connection.pathname.slice(1)),
    PGSSLMODE: sslDisabled ? "disable" : "verify-full",
    PGAPPNAME: settingName.toLowerCase().replaceAll("_", "-"),
  };
  const ca = process.env.DATABASE_SSL_CA?.replaceAll("\\n", "\n");
  if (ca) {
    const caPath = join(tempDirectory, "database-ca.pem");
    return writeFile(caPath, ca, { mode: 0o600 }).then(() => {
      env.PGSSLROOTCERT = caPath;
      return env;
    });
  }
  return Promise.resolve(env);
}

async function connectBackupDestination(databaseUrl) {
  const connection = parseDatabaseUrl(databaseUrl, "BACKUP_DESTINATION_DATABASE_URL");
  for (const option of ["sslmode", "sslcert", "sslkey", "sslrootcert"]) {
    connection.searchParams.delete(option);
  }
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(connection.hostname);
  const sslDisabled = process.env.DATABASE_SSL_MODE === "disable";
  if (sslDisabled && (!localHost || process.env.NODE_ENV === "production" || process.env.VERCEL)) {
    fail(503, "SSL solo puede desactivarse para una base local en desarrollo.");
  }
  const ca = process.env.DATABASE_SSL_CA?.replaceAll("\\n", "\n");
  const client = new Client({
    connectionString: connection.toString(),
    ssl: sslDisabled ? false : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    connectionTimeoutMillis: 8000,
    query_timeout: 12000,
  });
  try {
    await client.connect();
    return client;
  } catch (error) {
    await client.end().catch(() => {});
    if (error.code === "28P01") {
      fail(503, "PostgreSQL rechazó las credenciales de BACKUP_DESTINATION_DATABASE_URL.");
    }
    if (error.code === "ENOTFOUND" || error.code === "ECONNREFUSED" || error.code === "ETIMEDOUT") {
      fail(503, "No se pudo alcanzar el servidor PostgreSQL indicado en BACKUP_DESTINATION_DATABASE_URL.");
    }
    fail(503, "No se pudo conectar con la base PostgreSQL destino.");
  }
}

function pgDumpFailure(stderr, signal, bestEffort) {
  const message = stderr.toLowerCase();
  if (message.includes("row-level security")) {
    return Object.assign(
      new Error(bestEffort
        ? "No se pudo exportar parte de las filas visibles con los permisos actuales de PostgreSQL."
        : "La cuenta de backup no puede leer todas las filas protegidas por RLS."),
      { status: 503 },
    );
  }
  if (message.includes("permission denied")) {
    return Object.assign(
      new Error(bestEffort
        ? "No se pudo exportar parte de la base con los permisos actuales de PostgreSQL."
        : "La cuenta de backup no tiene permisos suficientes para exportar PostgreSQL."),
      { status: 503 },
    );
  }
  if (signal === "SIGTERM") {
    return Object.assign(new Error("La generación del backup excedió el límite de 15 minutos."), { status: 504 });
  }
  return Object.assign(
    new Error("No se pudo generar el backup de PostgreSQL. Revisa los permisos de origen y la versión de pg_dump."),
    { status: 503 },
  );
}

function runPgDump(filePath, env, { bestEffort, excludedTables }) {
  return new Promise((resolve, reject) => {
    let child;
    const args = pgDumpArguments(filePath, { bestEffort, excludedTables });
    try {
      child = spawn("pg_dump", args, {
        env,
        stdio: ["ignore", "ignore", "pipe"],
        timeout: backupTimeout,
      });
    } catch {
      reject(Object.assign(new Error("No se pudo iniciar pg_dump."), { status: 503 }));
      return;
    }

    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 4096) stderr += chunk.slice(0, 4096 - stderr.length);
    });
    child.once("error", (error) => {
      reject(Object.assign(
        new Error(error.code === "ENOENT"
          ? "pg_dump no está instalado en el servidor local."
          : "No se pudo iniciar pg_dump."),
        { status: 503 },
      ));
    });
    child.once("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(pgDumpFailure(stderr, signal, bestEffort));
    });
  });
}

export function pgDumpArguments(filePath, { bestEffort, excludedTables }) {
  return [
    "--format=custom",
    "--no-owner",
    "--no-acl",
    "--schema",
    sourceSchema,
    ...(bestEffort ? ["--enable-row-security", "--inserts"] : []),
    ...excludedTables.flatMap((table) => ["--exclude-table-data", table]),
    "--file",
    filePath,
  ];
}

async function tablesWithoutSelect(client) {
  const result = await client.query(`
    SELECT format('%I.%I', n.nspname, c.relname) AS table_name
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p', 'm')
      AND n.nspname = '${sourceSchema}'
      AND NOT pg_catalog.has_table_privilege(current_user, c.oid, 'SELECT')
    ORDER BY n.nspname, c.relname
  `);
  return result.rows.map((row) => row.table_name);
}

export async function ensureBackupPolicyRoles(sourceClient, destinationClient) {
  const sourceRoles = await sourceClient.query(`
    SELECT DISTINCT role.rolname
    FROM pg_catalog.pg_policy policy
    JOIN pg_catalog.pg_class relation ON relation.oid = policy.polrelid
    JOIN pg_catalog.pg_namespace schema ON schema.oid = relation.relnamespace
    CROSS JOIN LATERAL unnest(policy.polroles) AS policy_role(role_oid)
    JOIN pg_catalog.pg_roles role ON role.oid = policy_role.role_oid
    WHERE schema.nspname = $1
    ORDER BY role.rolname
  `, [sourceSchema]);

  for (const { rolname } of sourceRoles.rows) {
    const existingRole = await destinationClient.query(
      "SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = $1",
      [rolname],
    );
    if (existingRole.rows.length) continue;

    const identifier = await destinationClient.query(
      "SELECT format('%I', $1::text) AS value",
      [rolname],
    );
    await destinationClient.query(`CREATE ROLE ${identifier.rows[0].value} NOLOGIN`);
  }
}

export function pgRestoreDiagnostic(stderr) {
  const lines = stderr.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const diagnostic = lines.find((line) => /\bERROR:/i.test(line))
    ?? lines.find((line) => /pg_restore:\s*error:/i.test(line))
    ?? lines[0]
    ?? "sin detalle de pg_restore";
  const commandLine = lines.find((line) => /^Command was:/i.test(line));
  const command = commandLine?.match(
    /^Command was:\s*((?:CREATE|ALTER|DROP)\s+(?:(?:OR REPLACE|IF EXISTS|ONLY)\s+)*(?:SCHEMA|TABLE|FUNCTION|VIEW|TYPE|INDEX|SEQUENCE|TRIGGER)\s+(?:"[^"]+"|[\w.]+))/i,
  )?.[1];
  return [diagnostic, command && `comando ${command}`].filter(Boolean).join("; ")
    .replace(/postgres(?:ql)?:\/\/[^\s"'<>]+/gi, "postgresql://[redacted]")
    .replace(/\bat\s+"[^"]+"/gi, 'at "[redacted-host]"')
    .replace(/\b(?:host|hostname)\s*[:=]\s*["']?[^,\s"']+/gi, "host=[redacted]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[redacted-host]")
    .replace(/\bpassword\s*[:=]\s*[^,\s;]+/gi, "password=[redacted]")
    .slice(0, 400);
}

export function orderPgRestoreList(listing) {
  const lines = listing.split(/\r?\n/);
  const functions = [
    {
      matcher: "FUNCTION cinepollis prepare_entry() ",
      name: "prepare_entry",
      tables: ["titles"],
    },
    {
      matcher: "FUNCTION cinepollis record_movie(uuid, bigint, uuid) ",
      name: "record_movie",
      tables: ["shared_plans", "titles", "movie_views", "entries"],
    },
    {
      matcher: "FUNCTION cinepollis undo_movie_today(uuid, bigint, uuid) ",
      name: "undo_movie_today",
      tables: ["shared_plans", "movie_views", "entries"],
    },
    {
      matcher: "FUNCTION cinepollis publish_entry() ",
      name: "publish_entry",
      tables: ["activity_outbox", "entries", "users", "titles"],
    },
    {
      matcher: "FUNCTION cinepollis sync_first_rating() ",
      name: "sync_first_rating",
      tables: ["movie_views", "entries", "titles"],
    },
    {
      matcher: "FUNCTION cinepollis register_login_failure(uuid) ",
      name: "register_login_failure",
      tables: ["users"],
    },
    {
      matcher: "FUNCTION cinepollis start_login_session(",
      name: "start_login_session",
      tables: ["users", "login_sessions"],
    },
    {
      matcher: "FUNCTION cinepollis touch_login_session(bytea) ",
      name: "touch_login_session",
      tables: ["users", "login_sessions"],
    },
    {
      matcher: "FUNCTION cinepollis viewing_history(uuid, uuid, date, date) ",
      name: "viewing_history",
      tables: ["movie_views", "users", "titles"],
    },
    {
      matcher: "FUNCTION cinepollis publish_history_privacy() ",
      name: "publish_history_privacy",
      tables: ["activity_outbox", "entries", "titles"],
    },
  ];
  for (const { matcher, name, tables } of functions) {
    const functionIndex = lines.findIndex((line) =>
      /^\s*\d+;/.test(line) && line.includes(matcher));
    if (functionIndex === -1) continue;

    const tableIndexes = tables.map((table) => lines.findIndex((line) =>
      /^\s*\d+;/.test(line) && line.includes(`TABLE cinepollis ${table} `)));
    const missingTable = tables[tableIndexes.findIndex((index) => index === -1)];
    if (missingTable) {
      throw Object.assign(new Error(
        `El backup contiene ${name}, pero no la tabla cinepollis.${missingTable}.`,
      ), { status: 503 });
    }
    const tableIndex = Math.max(...tableIndexes);
    if (functionIndex <= tableIndex) {
      const [functionEntry] = lines.splice(functionIndex, 1);
      const updatedTableIndexes = tables.map((table) => lines.findIndex((line) =>
        /^\s*\d+;/.test(line) && line.includes(`TABLE cinepollis ${table} `)));
      lines.splice(Math.max(...updatedTableIndexes) + 1, 0, functionEntry);
    }
  }
  return lines.join("\n");
}

export function pgRestoreFailure(stderr, signal) {
  const message = stderr.toLowerCase();
  if (signal === "SIGTERM") {
    return Object.assign(new Error("La restauración del backup excedió el límite de 15 minutos."), { status: 504 });
  }
  const diagnostic = pgRestoreDiagnostic(stderr);
  if (message.includes("permission denied") || message.includes("must be owner")) {
    return Object.assign(
      new Error(`La cuenta destino no tiene permisos suficientes para restaurar PostgreSQL. Detalle: ${diagnostic}`),
      { status: 503 },
    );
  }
  return Object.assign(
    new Error(`No se pudo restaurar el backup en Supabase. Detalle: ${diagnostic}`),
    { status: 503 },
  );
}

async function runPgRestore(filePath, env) {
  const listPath = join(dirname(filePath), "restore.list");
  const listing = await new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn("pg_restore", ["--list", filePath], {
        env,
        stdio: ["ignore", "pipe", "pipe"],
        timeout: backupTimeout,
      });
    } catch {
      reject(Object.assign(new Error("No se pudo leer el índice del backup."), { status: 503 }));
      return;
    }

    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 4096) stderr += chunk.slice(0, 4096 - stderr.length);
    });
    child.once("error", (error) => {
      reject(Object.assign(
        new Error(error.code === "ENOENT"
          ? "pg_restore no está instalado en el servidor local."
          : "No se pudo leer el índice del backup."),
        { status: 503 },
      ));
    });
    child.once("close", (code, signal) => {
      if (code === 0) resolve(stdout);
      else {
        console.error("No se pudo leer el índice de pg_restore:", pgRestoreDiagnostic(stderr));
        reject(pgRestoreFailure(stderr, signal));
      }
    });
  });
  await writeFile(listPath, orderPgRestoreList(listing), { mode: 0o600 });

  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn("pg_restore", [
        "--use-list",
        listPath,
        "--exit-on-error",
        "--single-transaction",
        "--clean",
        "--if-exists",
        "--no-owner",
        "--no-acl",
        "--exclude-schema",
        auditSchema,
        "--dbname",
        env.PGDATABASE,
        filePath,
      ], {
        env,
        stdio: ["ignore", "ignore", "pipe"],
        timeout: backupTimeout,
      });
    } catch {
      reject(Object.assign(new Error("No se pudo iniciar pg_restore."), { status: 503 }));
      return;
    }

    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 4096) stderr += chunk.slice(0, 4096 - stderr.length);
    });
    child.once("error", (error) => {
      reject(Object.assign(
        new Error(error.code === "ENOENT"
          ? "pg_restore no está instalado en el servidor local."
          : "No se pudo iniciar pg_restore."),
        { status: 503 },
      ));
    });
    child.once("close", (code, signal) => {
      if (code === 0) resolve();
      else {
        console.error("pg_restore falló:", pgRestoreDiagnostic(stderr));
        reject(pgRestoreFailure(stderr, signal));
      }
    });
  });
}

async function ensureBackupAuditTable(client) {
  await client.query(`CREATE SCHEMA IF NOT EXISTS ${auditSchema}`);
  await client.query(`REVOKE ALL ON SCHEMA ${auditSchema} FROM PUBLIC`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS ${auditSchema}.admin_backups (
      id uuid PRIMARY KEY,
      created_at timestamptz NOT NULL,
      created_by uuid NOT NULL,
      created_by_username text NOT NULL,
      created_by_display_name text NOT NULL,
      reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
      storage_bucket text NOT NULL,
      storage_path text NOT NULL UNIQUE,
      size_bytes bigint NOT NULL CHECK (size_bytes > 0),
      sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
      partial boolean NOT NULL,
      excluded_table_count integer NOT NULL CHECK (excluded_table_count >= 0)
    )
  `);
  await client.query(`REVOKE ALL ON TABLE ${auditSchema}.admin_backups FROM PUBLIC`);
  await client.query(`
    CREATE INDEX IF NOT EXISTS admin_backups_created_at
    ON ${auditSchema}.admin_backups(created_at DESC)
  `);
}

async function backupHistory() {
  const databaseUrl = process.env.BACKUP_DESTINATION_DATABASE_URL?.trim();
  if (!databaseUrl) {
    fail(503, "Falta configurar BACKUP_DESTINATION_DATABASE_URL para consultar el historial.");
  }
  const client = await connectBackupDestination(databaseUrl);
  try {
    const table = await client.query(
      "SELECT to_regclass($1) IS NOT NULL AS exists",
      [`${auditSchema}.admin_backups`],
    );
    if (!table.rows[0].exists) return [];

    const result = await client.query(`
      SELECT id, created_at, created_by_username, created_by_display_name, reason
      FROM ${auditSchema}.admin_backups
      ORDER BY created_at DESC, id DESC
    `);
    return result.rows;
  } finally {
    try {
      await client.end();
    } catch {
      console.error("No se pudo cerrar la conexión del historial de backups.");
    }
  }
}

function storageHeaders(serviceKey) {
  return {
    apikey: serviceKey,
    Authorization: "Bearer " + serviceKey,
  };
}

async function storageRequest(config, path, options = {}) {
  try {
    return await fetch(config.storageBaseUrl + "/storage/v1" + path, {
      ...options,
      headers: { ...storageHeaders(config.serviceKey), ...options.headers },
    });
  } catch {
    fail(503, "No se pudo conectar con Supabase Storage.");
  }
}

async function ensurePrivateBucket(config) {
  const bucketPath = "/bucket/" + encodeURIComponent(bucketName);
  let response = await storageRequest(config, bucketPath);
  let missingBucket = response.status === 404;
  if (response.status === 400) {
    let body;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    missingBucket = isMissingBucketResponse(response.status, body);
  }
  if (missingBucket) {
    response = await storageRequest(config, "/bucket", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: bucketName, name: bucketName, public: false }),
    });
    if (!response.ok && response.status !== 409) {
      fail(503, "No se pudo crear el bucket privado de backups en Supabase Storage.");
    }
    response = await storageRequest(config, bucketPath);
  }
  if (!response.ok) {
    fail(503, "No se pudo validar el bucket de backups. Revisa la service-role key de Supabase.");
  }
  const bucket = await response.json();
  if (bucket.public !== false) {
    fail(503, "El bucket cinepollis-backups existe pero no es privado.");
  }
}

function objectPath(date, id) {
  return date.toISOString().slice(0, 7) + "/" + id + ".dump";
}

async function uploadBackup(config, path, filePath, size) {
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const response = await storageRequest(
    config,
    "/object/" + encodeURIComponent(bucketName) + "/" + encodedPath,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(size),
        "x-upsert": "false",
      },
      body: Readable.toWeb(createReadStream(filePath)),
      duplex: "half",
    },
  );
  if (!response.ok) {
    fail(response.status === 413 ? 413 : 503,
      response.status === 413
        ? "El backup supera el límite de tamaño del bucket."
        : "Supabase Storage no pudo guardar el archivo de backup.");
  }
}

async function deleteBackupObject(config, path) {
  const response = await storageRequest(config, "/object/" + encodeURIComponent(bucketName), {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: [path] }),
  });
  return response.ok;
}

async function sha256File(filePath) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex");
}

function auditFailure(error) {
  if (error.code === "42501") {
    return "La conexión destino no tiene permisos para guardar la auditoría del backup.";
  }
  return "No se pudo registrar la auditoría en la base destino.";
}

export default async function createAdminBackup(request, response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  if (!["GET", "POST"].includes(request.method)) {
    response.setHeader("Allow", "GET, POST");
    response.statusCode = 405;
    response.end(JSON.stringify({ error: "Método no permitido." }));
    return;
  }

  let tempDirectory;
  let client;
  let destinationClient;
  let lockAcquired = false;
  try {
    if ((request.method !== "GET" || request.headers.origin) && !originAllowed(request)) {
      fail(403, "Origen de solicitud no permitido.");
    }
    const user = await currentUser(request);
    if (!user) {
      fail(401, request.method === "GET"
        ? "Inicia sesión para revisar el historial de backups."
        : "Inicia sesión para crear un backup.");
    }
    if (!user.is_admin) fail(403, "Solo el administrador puede crear backups.");
    if (request.method === "GET") {
      response.statusCode = 200;
      response.end(JSON.stringify({ backups: await backupHistory() }));
      return;
    }
    if (process.env.VERCEL) {
      fail(503, "Crear backups requiere el worker local con pg_dump; todavía no está habilitado en Vercel.");
    }
    const body = await readBody(request);
    const reason = backupReason(body.reason);
    const config = backupConfig();
    await ensurePrivateBucket(config);

    client = await getPostgres().connect();
    const lockResult = await client.query(
      "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired",
      [backupLockName],
    );
    if (!lockResult.rows[0].acquired) {
      fail(409, "Ya se está creando otro backup. Intenta de nuevo cuando termine.");
    }
    lockAcquired = true;

    const schemaCollision = await client.query(
      "SELECT to_regnamespace($1) IS NOT NULL AS exists",
      [auditSchema],
    );
    if (schemaCollision.rows[0].exists) {
      fail(503, "El origen usa el esquema reservado para auditoría del backup; no se puede restaurar sin omitir datos.");
    }

    destinationClient = await connectBackupDestination(config.destinationDatabaseUrl);
    await ensureBackupPolicyRoles(client, destinationClient);
    await ensureBackupAuditTable(destinationClient);
    tempDirectory = await mkdtemp(join(tmpdir(), "cinepollis-backup-"));
    const backupId = randomUUID();
    const createdAt = new Date();
    const filePath = join(tempDirectory, backupId + ".dump");
    const excludedTables = config.bestEffort ? await tablesWithoutSelect(client) : [];
    const sourceSetting = config.bestEffort ? "DATABASE_URL" : "BACKUP_DATABASE_URL";
    const sourceEnv = await postgresEnvironment(config.databaseUrl, tempDirectory, sourceSetting);
    await runPgDump(filePath, sourceEnv, { bestEffort: config.bestEffort, excludedTables });
    const fileStats = await stat(filePath);
    if (!fileStats.size) fail(503, "pg_dump generó un archivo vacío; no se guardó el backup.");
    const checksum = await sha256File(filePath);
    const path = objectPath(createdAt, backupId);
    await uploadBackup(config, path, filePath, fileStats.size);
    try {
      const destinationEnv = await postgresEnvironment(
        config.destinationDatabaseUrl,
        tempDirectory,
        "BACKUP_DESTINATION_DATABASE_URL",
      );
      await destinationClient.query(`CREATE SCHEMA IF NOT EXISTS ${sourceSchema}`);
      await runPgRestore(filePath, destinationEnv);
    } catch (error) {
      const removed = await deleteBackupObject(config, path).catch(() => false);
      if (!removed) {
        fail(503, "La restauración falló y el archivo dump permanece en Storage; contacta al administrador.");
      }
      throw error;
    }

    try {
      await destinationClient.query(
        `INSERT INTO ${auditSchema}.admin_backups(
           id,created_at,created_by,created_by_username,created_by_display_name,reason,
           storage_bucket,storage_path,size_bytes,sha256,partial,excluded_table_count
         ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [backupId, createdAt, user.id, user.username, user.display_name, reason,
          bucketName, path, fileStats.size, checksum, config.bestEffort, excludedTables.length],
      );
    } catch (error) {
      console.error("No se pudo registrar la auditoría del backup:", error.code || error.name || "Error");
      fail(503, `La restauración terminó, pero ${auditFailure(error)} El archivo .dump permanece en Storage.`);
    }
    response.statusCode = 201;
    response.end(JSON.stringify({
      backup: {
        id: backupId,
        created_at: createdAt,
        created_by_username: user.username,
        created_by_display_name: user.display_name,
        reason,
        size_bytes: fileStats.size,
        sha256: checksum,
        partial: config.bestEffort,
        excluded_table_count: excludedTables.length,
      },
    }));
  } catch (error) {
    if (!error.status) console.error("No se pudo completar un backup de PostgreSQL:", error.name || "Error");
    response.statusCode = error.status || 503;
    response.end(JSON.stringify({
      error: error.status ? error.message : "No se pudo completar el backup. Revisa la configuración del servidor.",
    }));
  } finally {
    if (destinationClient) {
      try {
        await destinationClient.end();
      } catch {
        console.error("No se pudo cerrar la conexión de auditoría del backup.");
      }
    }
    if (client) {
      if (lockAcquired) {
        try {
          await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [backupLockName]);
        } catch {
          console.error("No se pudo liberar el bloqueo de backups; se cerrará la conexión.");
          client.release(true);
          client = null;
        }
      }
      client?.release();
    }
    if (tempDirectory) {
      try {
        await rm(tempDirectory, { recursive: true, force: true });
      } catch {
        console.error("No se pudo limpiar el directorio temporal del backup.");
      }
    }
  }
}
