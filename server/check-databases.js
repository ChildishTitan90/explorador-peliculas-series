import { getPostgres, closeDatabases } from "./databases.js";

try {
  const pool = getPostgres();
  await pool.query("SELECT 1 FROM cinepollis.users LIMIT 1");
  const required = ["public_activity", "products", "carts", "cart_items", "purchases", "purchase_items", "payment_cards"];
  const { rows } = await pool.query(
    "SELECT name,to_regclass('cinepollis.' || name) IS NOT NULL AS installed FROM unnest($1::text[]) AS name",
    [required],
  );
  const { rows: [checkout] } = await pool.query(
    "SELECT to_regprocedure('cinepollis.simulate_checkout(uuid,uuid)') IS NOT NULL AS installed",
  );
  if (!rows.every(row => row.installed) || !checkout.installed) {
    console.error("PostgreSQL local: conexión correcta; faltan migraciones de compras, actividad o tarjetas (013 a 015).");
    process.exitCode = 1;
  } else console.log("PostgreSQL local: conexión, usuarios, actividad y esquema de compras correctos.");
} catch {
  console.error("PostgreSQL local: revisa .env.server.compras.local, credenciales, permisos y puerto. Solo se admite localhost y la base cinepollis.");
  process.exitCode = 1;
} finally { await closeDatabases(); }
