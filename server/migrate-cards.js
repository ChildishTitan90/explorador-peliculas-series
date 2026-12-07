import { readFile } from "node:fs/promises";
import { getPostgres, closeDatabases } from "./databases.js";

try {
  const pool = getPostgres();
  const { rows: [state] } = await pool.query("SELECT current_database() AS name,to_regclass('cinepollis.payment_cards') IS NOT NULL AS installed");
  if (state.name !== "cinepollis") throw new Error("Selecciona la base local cinepollis.");
  if (state.installed) {
    await pool.query("SELECT payment_card_id,payment_card_snapshot FROM cinepollis.purchases LIMIT 0");
    console.log("Tarjetas de prueba: migración 015 ya instalada.");
  } else {
    await pool.query(await readFile(new URL("../database/postgresql/015_tarjetas_simuladas.sql", import.meta.url), "utf8"));
    console.log("Migración 015 aplicada en cinepollis local; se conservaron los datos existentes.");
  }
} catch (error) {
  console.error("No se pudo instalar la migración de tarjetas: " + error.message);
  process.exitCode = 1;
} finally { await closeDatabases(); }
