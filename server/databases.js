import { Pool } from "pg";

let postgres;


function requiredSetting(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(name + "_MISSING");
  return value;
}

export function getPostgres() {
  if (!postgres) {
    const connection = localDatabaseUrl(requiredSetting("DATABASE_URL"));
    if (!["postgres:", "postgresql:"].includes(connection.protocol)) {
      throw new Error("DATABASE_URL_INVALID");
    }
    // Keep TLS certificate verification enabled even if the URI has SSL options.
    for (const option of ["sslmode", "sslcert", "sslkey", "sslrootcert"]) {
      connection.searchParams.delete(option);
    }
    const localOnly = ["localhost", "127.0.0.1", "[::1]"].includes(connection.hostname);
    // PostgreSQL de la laptop no requiere TLS; verify-full permite activarlo.
    const disableTls = process.env.DATABASE_SSL_MODE !== "verify-full";
    if (disableTls && (!localOnly || process.env.VERCEL || process.env.NODE_ENV === "production")) {
      throw new Error("DATABASE_SSL_DISABLE_LOCAL_ONLY");
    }
    const ca = process.env.DATABASE_SSL_CA?.replaceAll("\\n", "\n");
    postgres = new Pool({
      connectionString: connection.toString(),
      ssl: disableTls ? false : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
      max: 3,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 10000,
      statement_timeout: 10000,
      query_timeout: 12000,
      allowExitOnIdle: true,
    });
    // Idle connection failures must not crash the process or print credentials.
    postgres.on("error", () => {
      console.error("PostgreSQL: conexión inactiva interrumpida.");
    });
  }
  return postgres;
}

export async function closeDatabases() {
  const pool = postgres;
  postgres = undefined;
  await pool?.end();
}

export function localDatabaseUrl(value) {
  let connection;
  try { connection = new URL(value); }
  catch { throw new Error("DATABASE_URL_INVALID"); }
  if (!["postgres:", "postgresql:"].includes(connection.protocol)) throw new Error("DATABASE_URL_INVALID");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(connection.hostname)
    || !/^\/(cinepollis|cinepollis_test_[a-z0-9_]+)$/.test(connection.pathname)
    || process.env.VERCEL || process.env.NODE_ENV === "production") {
    throw new Error("DATABASE_LOCAL_ONLY");
  }
  return connection;
}
