import test from "node:test";
import assert from "node:assert/strict";
import {
  backupReason,
  ensureBackupPolicyRoles,
  isMissingBucketResponse,
  pgDumpArguments,
  pgRestoreDiagnostic,
  pgRestoreFailure,
  orderPgRestoreList,
  samePostgresDatabase,
  selectBackupSource,
} from "./adminBackups.js";

test("valida y normaliza la razón del backup", () => {
  assert.equal(backupReason("  Respaldo previo a una actualización  "), "Respaldo previo a una actualización");
});

for (const value of ["", "  ", "x".repeat(501), null]) {
  test("rechaza una razón vacía, demasiado larga o inválida", () => {
    assert.throws(() => backupReason(value), (error) => error.status === 400);
  });
}

test("reconoce un mismo proyecto Supabase aunque use otro pooler", () => {
  assert.equal(
    samePostgresDatabase(
      "postgresql://postgres.abcdefghijklmnopqrst:secret@aws-1-us-west-2.pooler.supabase.com:5432/postgres",
      "postgresql://vic.abcdefghijklmnopqrst:secret@aws-0-us-east-2.pooler.supabase.com:6543/postgres",
    ),
    true,
  );
});

test("permite proyectos Supabase distintos en el mismo pooler regional", () => {
  assert.equal(
    samePostgresDatabase(
      "postgresql://postgres.abcdefghijklmnopqrst:secret@aws-0-us-east-2.pooler.supabase.com:5432/postgres",
      "postgresql://postgres.zyxwvutsrqponmlkjihg:secret@aws-0-us-east-2.pooler.supabase.com:5432/postgres",
    ),
    false,
  );
});

test("reconoce un mismo host y base si no puede inferir la referencia Supabase", () => {
  assert.equal(
    samePostgresDatabase(
      "postgresql://backup:secret@db.example.com:5432/postgres",
      "postgresql://postgres:other@db.example.com:5432/postgres",
    ),
    true,
  );
});

test("usa DATABASE_URL para un backup parcial si no hay una conexión privilegiada", () => {
  assert.deepEqual(
    selectBackupSource("postgresql://vic:secret@source.example.com/postgres", ""),
    { databaseUrl: "postgresql://vic:secret@source.example.com/postgres", bestEffort: true },
  );
});

test("usa BACKUP_DATABASE_URL cuando se configuró la conexión privilegiada", () => {
  assert.deepEqual(
    selectBackupSource(
      "postgresql://vic:secret@source.example.com/postgres",
      " postgresql://postgres:secret@source.example.com/postgres ",
    ),
    { databaseUrl: "postgresql://postgres:secret@source.example.com/postgres", bestEffort: false },
  );
});

test("reconoce el 400 de Supabase Storage cuando el bucket no existe", () => {
  assert.equal(isMissingBucketResponse(400, { message: "Bucket not found" }), true);
  assert.equal(isMissingBucketResponse(400, { message: "Invalid API key" }), false);
  assert.equal(isMissingBucketResponse(404, null), true);
});

test("crea roles RLS ausentes como NOLOGIN y conserva los roles existentes", async () => {
  const createdRoles = [];
  const sourceClient = {
    async query(query, parameters) {
      assert.match(query, /pg_catalog\.pg_policy/);
      assert.deepEqual(parameters, ["cinepollis"]);
      return { rows: [{ rolname: "gibran" }, { rolname: "vic" }] };
    },
  };
  const destinationClient = {
    async query(query, parameters) {
      if (query.includes("FROM pg_catalog.pg_roles WHERE rolname")) {
        return { rows: parameters[0] === "vic" ? [{ "?column?": 1 }] : [] };
      }
      if (query.includes("SELECT format")) return { rows: [{ value: `"${parameters[0]}"` }] };
      createdRoles.push(query);
      return { rows: [] };
    },
  };

  await ensureBackupPolicyRoles(sourceClient, destinationClient);
  assert.deepEqual(createdRoles, ['CREATE ROLE "gibran" NOLOGIN']);
});

test("el dump parcial solo exporta Cinepollis y mantiene el filtrado RLS", () => {
  const args = pgDumpArguments("/tmp/backup.dump", {
    bestEffort: true,
    excludedTables: ['"cinepollis"."private_table"'],
  });
  const schemaIndex = args.indexOf("--schema");
  assert.equal(args[schemaIndex + 1], "cinepollis");
  assert.ok(args.includes("--enable-row-security"));
  assert.ok(args.includes("--inserts"));
  assert.ok(args.includes("--exclude-table-data"));
});

test("el diagnóstico de pg_restore oculta host, IP y contraseña", () => {
  const diagnostic = pgRestoreDiagnostic(
    'pg_restore: error: connection to server at "db.example.com" (203.0.113.8), password=secret',
  );
  assert.match(diagnostic, /host/);
  assert.doesNotMatch(diagnostic, /db\.example\.com|203\.0\.113\.8|secret/);
});

test("el diagnóstico de pg_restore incluye el objeto DDL que falló sin mostrar su SQL", () => {
  const diagnostic = pgRestoreDiagnostic([
    'pg_restore: error: could not execute query: ERROR: schema "cinepollis" does not exist',
    "Command was: CREATE TABLE cinepollis.entries (review text);",
  ].join("\n"));
  assert.match(diagnostic, /comando CREATE TABLE cinepollis\.entries/);
  assert.doesNotMatch(diagnostic, /review text/);
});

test("el error de restauración explica la falta de propiedad y oculta datos de conexión", () => {
  const error = pgRestoreFailure(
    'pg_restore: error: ERROR: must be owner of schema cinepollis at "db.example.com" (203.0.113.8), password=secret',
  );
  assert.equal(error.status, 503);
  assert.match(error.message, /permisos suficientes/);
  assert.match(error.message, /must be owner of schema cinepollis/);
  assert.doesNotMatch(error.message, /db\.example\.com|203\.0\.113\.8|secret/);
});

test("el error genérico de restauración incluye el diagnóstico SQL saneado", () => {
  const error = pgRestoreFailure(
    'pg_restore: error: could not execute query: ERROR: schema "cinepollis" does not exist',
  );
  assert.equal(error.status, 503);
  assert.match(error.message, /schema "cinepollis" does not exist/);
});

test("ordena record_movie después de crear shared_plans", () => {
  const listing = [
    "422; 1255 17833 FUNCTION cinepollis record_movie(uuid, bigint, uuid) postgres",
    "283; 1259 17700 TABLE cinepollis entries postgres",
    "282; 1259 17687 TABLE cinepollis titles postgres",
    "289; 1259 17770 TABLE cinepollis movie_views postgres",
    "290; 1259 17781 TABLE cinepollis shared_plans postgres",
    "3951; 0 17781 TABLE DATA cinepollis shared_plans postgres",
  ].join("\n");
  const reordered = orderPgRestoreList(listing).split("\n");
  const functionIndex = reordered.findIndex((line) => line.includes("FUNCTION cinepollis record_movie"));
  for (const table of ["entries", "titles", "movie_views", "shared_plans"]) {
    assert.ok(reordered.findIndex((line) => line.includes(`TABLE cinepollis ${table}`)) < functionIndex);
  }
});

test("ordena publish_entry después de crear sus tablas base", () => {
  const listing = [
    "419; 1255 17743 FUNCTION cinepollis publish_entry() postgres",
    "283; 1259 17700 TABLE cinepollis entries postgres",
    "282; 1259 17687 TABLE cinepollis titles postgres",
    "279; 1259 17651 TABLE cinepollis users postgres",
    "291; 1259 17782 TABLE cinepollis activity_outbox postgres",
  ].join("\n");
  const reordered = orderPgRestoreList(listing).split("\n");
  const functionIndex = reordered.findIndex((line) => line.includes("FUNCTION cinepollis publish_entry"));
  for (const table of ["activity_outbox", "entries", "titles", "users"]) {
    assert.ok(reordered.findIndex((line) => line.includes(`TABLE cinepollis ${table}`)) < functionIndex);
  }
});

test("ordena las funciones de sesión después de sus tablas", () => {
  const listing = [
    "415; 1255 17680 FUNCTION cinepollis register_login_failure(uuid) postgres",
    "416; 1255 17710 FUNCTION cinepollis start_login_session(uuid, bytea, timestamp with time zone) postgres",
    "279; 1259 17651 TABLE cinepollis users postgres",
    "284; 1259 17710 TABLE cinepollis login_sessions postgres",
  ].join("\n");
  const reordered = orderPgRestoreList(listing).split("\n");
  const usersIndex = reordered.findIndex((line) => line.includes("TABLE cinepollis users"));
  const sessionsIndex = reordered.findIndex((line) => line.includes("TABLE cinepollis login_sessions"));
  const registerIndex = reordered.findIndex((line) => line.includes("FUNCTION cinepollis register_login_failure"));
  const startIndex = reordered.findIndex((line) => line.includes("FUNCTION cinepollis start_login_session"));
  assert.ok(usersIndex < registerIndex);
  assert.ok(usersIndex < startIndex);
  assert.ok(sessionsIndex < startIndex);
});

test("ordena las funciones SQL y triggers después de las tablas que consultan", () => {
  const listing = [
    "417; 1255 17720 FUNCTION cinepollis viewing_history(uuid, uuid, date, date) postgres",
    "414; 1255 17640 FUNCTION cinepollis prepare_entry() postgres",
    "416; 1255 17710 FUNCTION cinepollis touch_login_session(bytea) postgres",
    "282; 1259 17687 TABLE cinepollis users postgres",
    "284; 1259 17710 TABLE cinepollis login_sessions postgres",
    "286; 1259 17730 TABLE cinepollis titles postgres",
    "289; 1259 17770 TABLE cinepollis movie_views postgres",
  ].join("\n");
  const reordered = orderPgRestoreList(listing).split("\n");
  const tableIndex = (table) => reordered.findIndex((line) => line.includes(`TABLE cinepollis ${table}`));
  const functionIndex = (name) => reordered.findIndex((line) => line.includes(`FUNCTION cinepollis ${name}`));
  assert.ok(tableIndex("titles") < functionIndex("prepare_entry"));
  assert.ok(tableIndex("users") < functionIndex("touch_login_session"));
  assert.ok(tableIndex("login_sessions") < functionIndex("touch_login_session"));
  assert.ok(tableIndex("movie_views") < functionIndex("viewing_history"));
  assert.ok(tableIndex("users") < functionIndex("viewing_history"));
  assert.ok(tableIndex("titles") < functionIndex("viewing_history"));
});

test("rechaza un índice que incluye record_movie sin su tipo compartido", () => {
  assert.throws(
    () => orderPgRestoreList("422; 1255 17833 FUNCTION cinepollis record_movie(uuid, bigint, uuid) postgres"),
    /no la tabla cinepollis\.shared_plans/,
  );
});
