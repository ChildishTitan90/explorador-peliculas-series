-- Cinepollis LOCAL: calificaciones, criticas y Actividad solo en PostgreSQL.
-- Si ya ejecutaste la primera version de 01_esquema_completo_local.sql,
-- ejecuta SOLO esta migracion sobre cinepollis.
-- La version nueva de 01 ya la incluye: no es necesario repetirla.
-- No copia datos de Supabase/Atlas ni abre conexiones a otros servicios.
BEGIN;
SET LOCAL search_path = cinepollis, public;
SET LOCAL lock_timeout = '5s';

DO $local_guard$
BEGIN
  IF current_database() <> 'cinepollis' AND current_database() !~ '^cinepollis_test_[a-z0-9_]+$' THEN
    RAISE EXCEPTION 'Ejecuta este archivo solo en cinepollis';
  END IF;
  IF inet_server_addr() IS NOT NULL
     AND inet_server_addr() NOT IN ('127.0.0.1'::inet, '::1'::inet) THEN
    RAISE EXCEPTION 'Conecta al PostgreSQL de tu laptop por localhost';
  END IF;
  IF current_setting('server_version_num')::integer < 150000 THEN
    RAISE EXCEPTION 'Se requiere PostgreSQL 15 o superior';
  END IF;
END;
$local_guard$;

-- entries ya guarda score (0 a 5 en pasos de 0.5), review (hasta 4000
-- caracteres), spoiler y fechas, con una entrada por usuario/titulo.
-- Una critica requiere calificacion, igual que en el proyecto actual.
-- No se duplican las criticas en otro almacen.

-- Detener la cola antigua de sincronizacion. Se conservan las tablas,
-- funciones y filas anteriores para no borrar informacion.
-- No desactivar entries_prepare ni rating_view: mantienen las reglas
-- de calificaciones, fechas y peliculas vistas dentro de PostgreSQL.
ALTER TABLE entries DISABLE TRIGGER entries_publish;
ALTER TABLE users DISABLE TRIGGER users_publish_privacy;

CREATE INDEX IF NOT EXISTS entries_public_activity_order
  ON entries(first_rated_at DESC, id DESC) WHERE score IS NOT NULL;

-- Consulta directa: las ediciones, borrados y cambios de privacidad
-- se reflejan al consultar, sin workers ni sincronizacion con MongoDB.
-- Se exponen solo los campos publicos del perfil, nunca correo o password_hash.
-- security_invoker mantiene los permisos/RLS del rol que realiza la consulta.
CREATE OR REPLACE VIEW public_activity WITH (security_invoker = true) AS
SELECT
  e.id,
  e.user_id,
  e.title_id,
  e.score::double precision AS score,
  e.review,
  e.spoiler,
  e.first_rated_at AS published_at,
  e.updated_at,
  jsonb_build_object(
    'username', u.username,
    'displayName', u.display_name,
    'avatarUrl', u.avatar_url
  ) AS actor,
  jsonb_build_object(
    'kind', t.kind,
    'tmdbId', t.tmdb_id,
    'name', t.title,
    'seriesTmdbId', t.series_tmdb_id,
    'seasonNumber', t.season_number,
    'episodeNumber', t.episode_number,
    'posterPath', t.poster_path,
    'backdropPath', t.backdrop_path
  ) AS title
FROM entries e
JOIN users u ON u.id = e.user_id
JOIN titles t ON t.id = e.title_id
WHERE u.public_history AND e.score IS NOT NULL;

COMMENT ON VIEW public_activity IS
  'Actividad publica consultada directamente desde PostgreSQL; sin MongoDB.';

-- Ejemplo para el backend (primera pagina):
-- SELECT id, actor, title, score, review, spoiler, published_at
-- FROM cinepollis.public_activity
-- ORDER BY published_at DESC, id DESC LIMIT 21;
-- Devolver 20 filas y usar la extra para saber si hay otra pagina.
-- Las consultas privadas de calificaciones deben filtrar entries.user_id
-- con el ID obtenido de la sesion, usando parametros SQL.

-- IMPORTANTE: instalar SQL no cambia el codigo de Node.js.
-- En la rama local hay que cambiar server/activity.js para consultar esta
-- vista y quitar la llamada a syncActivity de server/account.js.
-- Tambien adaptar server/databases.js, server/check-databases.js y las pruebas
-- para dejar de importar/usar MongoDB. No basta con vaciar MONGODB_URI.
-- No arrancar el servidor con la conexion de Atlas del proyecto compartido.
COMMIT;
