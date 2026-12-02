-- LEGACY: el flujo actual registra la auditoría en el proyecto destino y no requiere esta migración.
-- Aplicar solo si se necesita conservar la auditoría anterior en la base de origen.
BEGIN;
SET LOCAL search_path = cinepollis, public;

CREATE TABLE admin_backups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_by_username text NOT NULL,
  created_by_display_name text NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  storage_bucket text NOT NULL,
  storage_path text NOT NULL UNIQUE,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$')
);

CREATE INDEX admin_backups_created_at ON admin_backups(created_at DESC);
ALTER TABLE admin_backups ENABLE ROW LEVEL SECURITY;

-- El rol de la app en el despliegue actual es vic; no expone la tabla a anon/authenticated.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vic') THEN
    EXECUTE 'GRANT SELECT, INSERT ON cinepollis.admin_backups TO vic';
    EXECUTE 'CREATE POLICY admin_backups_server_access ON cinepollis.admin_backups
      FOR ALL TO vic USING (true) WITH CHECK (true)';
  END IF;
END
$$;

COMMIT;
