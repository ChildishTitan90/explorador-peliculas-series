import { Pool } from "pg";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { localDatabaseUrl } from "./databases.js";

// Crea y elimina exclusivamente una base efímera propia; nunca vacía cinepollis.
const connection = localDatabaseUrl(process.env.DATABASE_URL);
if (connection.pathname !== "/cinepollis") throw new Error("Configura la base local cinepollis.");
const testName = "cinepollis_test_compras_" + randomBytes(8).toString("hex");
if (!/^cinepollis_test_compras_[a-f0-9]{16}$/.test(testName)) throw new Error("Nombre de pruebas inválido.");
const admin = new Pool({ connectionString: connection.toString(), ssl: false, max: 1 });
let database, created = false;
try {
  await admin.query('CREATE DATABASE "' + testName + '" TEMPLATE template0 ENCODING \'UTF8\'');
  created = true;
  connection.pathname = "/" + testName;
  database = new Pool({ connectionString: connection.toString(), ssl: false, max: 1 });
  const migrations = ["001_schema.sql", "004_estadisticas_planes.sql", "005_acceso_correo.sql",
    "006_control_acceso.sql", "007_proteccion_supabase.sql", "009_presentacion_titulos.sql",
    "010_privacidad_social.sql", "011_calificaciones_temporada.sql", "012_calificaciones_serie.sql",
    "013_compras_simuladas.sql", "014_actividad_solo_postgres.sql", "015_tarjetas_simuladas.sql"];
  for (const filename of migrations) {
    const sql = await readFile(new URL("../database/postgresql/" + filename, import.meta.url), "utf8");
    await database.query(sql);
  }
  await database.end();
  database = null;
  console.log("Pruebas HTTP con PostgreSQL en una base temporal local.");
  const code = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--test", "server/social.acceptance.test.js", "server/shop.acceptance.test.js"], {
      stdio: "inherit", env: { ...process.env, TEST_DATABASE_URL: connection.toString() },
    });
    child.once("error", reject);
    child.once("exit", code => resolve(code ?? 1));
  });
  process.exitCode = code;
} catch (error) {
  console.error("No se completaron las pruebas locales: " + error.message);
  process.exitCode = 1;
} finally {
  await database?.end();
  if (created) {
    await admin.query('DROP DATABASE "' + testName + '" WITH (FORCE)');
    console.log("Base temporal eliminada; cinepollis se conservó.");
  }
  await admin.end();
}
