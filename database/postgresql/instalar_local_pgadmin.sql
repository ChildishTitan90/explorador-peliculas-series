-- CINEPOLLIS: instalacion NUEVA LOCAL para pgAdmin / PostgreSQL 15+.
-- La base local cinepollis ya debe existir. Si ya la creaste, omite el archivo 00.
-- Si falta crearla, usa 00_crear_base_local.sql en postgres con Auto-commit.
-- Abre Query Tool sobre cinepollis y ejecuta TODO este archivo una sola vez.
-- Usar el mismo propietario para instalar y para la conexion local del servidor.
-- No usa comandos de psql como \ir o \connect: funciona en Query Tool.
-- Contiene el esquema vigente, 013_compras_simuladas y 014_actividad_solo_postgres.
-- No incluye roles del equipo (008), datos reales, credenciales ni MongoDB.
-- Es UNA transaccion: ante un error se revierte todo. No repetir sobre un esquema instalado.
-- Si pgAdmin deja la transaccion abortada, ejecutar ROLLBACK; antes de corregir/reintentar.
-- No ejecutar 013 / 014 aparte despues de este archivo: ya estan incluidas.
BEGIN;
SET LOCAL client_encoding = 'UTF8';

DO $installation_guard$
BEGIN
  IF current_database() <> 'cinepollis' THEN
    RAISE EXCEPTION 'Selecciona cinepollis en Query Tool';
  END IF;
  IF inet_server_addr() IS NOT NULL
     AND inet_server_addr() NOT IN ('127.0.0.1'::inet, '::1'::inet) THEN
    RAISE EXCEPTION 'Conecta al PostgreSQL local por localhost';
  END IF;
  IF current_setting('server_version_num')::integer < 150000 THEN
    RAISE EXCEPTION 'Se requiere PostgreSQL 15 o superior';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cinepollis') THEN
    RAISE EXCEPTION 'El esquema cinepollis ya existe; no se modifico';
  END IF;
END
$installation_guard$;


-- ===== Esquema existente: 001_schema.sql =====

-- PostgreSQL 15+; ejecutar UNA VEZ sobre una base vacía con ON_ERROR_STOP=1.
CREATE SCHEMA cinepollis;
SET LOCAL search_path = cinepollis, public;
CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 google_sub text NOT NULL UNIQUE,
 username text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9_]{3,24}$'),
 display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 60),
 avatar_url text,
 bio text NOT NULL DEFAULT '' CHECK (length(bio)<=240),
 created_at timestamptz NOT NULL DEFAULT now()
);
-- Correo y tokens OAuth no se publican ni se guardan en las proyecciones.
CREATE TABLE follows (
 follower_id uuid REFERENCES users ON DELETE CASCADE,
 followed_id uuid REFERENCES users ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(follower_id,followed_id), CHECK(follower_id<>followed_id)
);
CREATE INDEX follows_followed ON follows(followed_id,follower_id);
CREATE TABLE titles (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 kind text NOT NULL CHECK(kind IN ('movie','tv','episode')),
 tmdb_id bigint NOT NULL CHECK(tmdb_id>0),
 title text NOT NULL, poster_path text, backdrop_path text,
 series_tmdb_id bigint, season_number integer, episode_number integer,
 UNIQUE(kind,tmdb_id),
 CHECK ((kind='episode' AND series_tmdb_id IS NOT NULL AND season_number IS NOT NULL AND episode_number IS NOT NULL AND series_tmdb_id>0 AND season_number>=0 AND episode_number>0)
 OR (kind IN ('movie','tv') AND series_tmdb_id IS NULL AND season_number IS NULL AND episode_number IS NULL))
);
CREATE UNIQUE INDEX unique_episode_position ON titles(series_tmdb_id,season_number,episode_number) WHERE kind='episode';
CREATE TABLE entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 title_id bigint NOT NULL REFERENCES titles ON DELETE RESTRICT,
 favorite boolean NOT NULL DEFAULT false,
 watchlist boolean NOT NULL DEFAULT false,
 watched_at timestamptz,
 score numeric(2,1) CHECK(score BETWEEN 0 AND 5 AND mod(score*2,1)=0),
 review text NOT NULL DEFAULT '' CHECK(length(review)<=4000),
 spoiler boolean NOT NULL DEFAULT false,
 first_rated_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,title_id),
 CHECK(score IS NULL OR (watched_at IS NOT NULL AND first_rated_at IS NOT NULL)),
 CHECK(score IS NOT NULL OR review='')
);
CREATE INDEX entries_profile ON entries(user_id,watched_at DESC);
CREATE INDEX entries_title_ratings ON entries(title_id,first_rated_at DESC) WHERE score IS NOT NULL;
CREATE TABLE activity_outbox (
 version bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 entry_id uuid NOT NULL,
 payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 processed_at timestamptz
);
CREATE INDEX pending_outbox ON activity_outbox(version) WHERE processed_at IS NULL;
CREATE FUNCTION prepare_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k text;
BEGIN
 SELECT kind INTO k FROM cinepollis.titles WHERE id=NEW.title_id;
 IF NEW.score IS NOT NULL AND k='tv' THEN
  RAISE EXCEPTION 'Las series se califican a través de sus episodios';
 END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id OR NEW.user_id<>OLD.user_id OR NEW.title_id<>OLD.title_id THEN
   RAISE EXCEPTION 'La identidad de la entrada es inmutable';
  END IF;
  NEW.first_rated_at := OLD.first_rated_at;
 END IF;
 IF NEW.score IS NOT NULL THEN
  NEW.first_rated_at := COALESCE(NEW.first_rated_at,now());
  NEW.watched_at := COALESCE(NEW.watched_at,now());
  NEW.watchlist := false;
 ELSE
  NEW.review := ''; NEW.spoiler := false;
 END IF;
 NEW.updated_at := now();
 RETURN NEW;
END $$;
CREATE TRIGGER entries_prepare BEFORE INSERT OR UPDATE ON entries FOR EACH ROW EXECUTE FUNCTION prepare_entry();
CREATE FUNCTION publish_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e cinepollis.entries; u cinepollis.users; t cinepollis.titles;
BEGIN
 IF TG_OP='DELETE' THEN e:=OLD; ELSE e:=NEW; END IF;
 SELECT * INTO u FROM cinepollis.users WHERE id=e.user_id;
 SELECT * INTO t FROM cinepollis.titles WHERE id=e.title_id;
 INSERT INTO cinepollis.activity_outbox(entry_id,payload) VALUES(e.id,
 jsonb_build_object('entryId',e.id,'userId',e.user_id,'titleId',e.title_id::text,
 'visible',TG_OP<>'DELETE' AND e.score IS NOT NULL,'score',e.score,
 'review',e.review,'spoiler',e.spoiler,'publishedAt',e.first_rated_at,
 'actor',jsonb_build_object('username',u.username,'displayName',u.display_name,'avatarUrl',u.avatar_url),
 'title',jsonb_build_object('kind',t.kind,'tmdbId',t.tmdb_id,'name',t.title,
 'seriesTmdbId',t.series_tmdb_id,'seasonNumber',t.season_number,'episodeNumber',t.episode_number,
 'posterPath',t.poster_path,'backdropPath',t.backdrop_path)));
 RETURN NULL;
END $$;
CREATE TRIGGER entries_publish AFTER INSERT OR UPDATE OR DELETE ON entries FOR EACH ROW EXECUTE FUNCTION publish_entry();
-- Notas directas de películas y episodios. No se mezclan promedios de series con episodios.
CREATE VIEW profile_stats AS
 SELECT u.id user_id,
 (SELECT count(*) FROM follows f WHERE f.followed_id=u.id) followers,
 (SELECT count(*) FROM follows f WHERE f.follower_id=u.id) following,
 count(e.id) FILTER(WHERE t.kind='movie' AND e.watched_at IS NOT NULL) movies_watched,
 count(e.id) FILTER(WHERE t.kind='episode' AND e.watched_at IS NOT NULL) episodes_watched,
 count(e.score) ratings_count, round(avg(e.score),2) average_score
 FROM users u LEFT JOIN entries e ON e.user_id=u.id LEFT JOIN titles t ON t.id=e.title_id GROUP BY u.id;
CREATE VIEW season_scores AS
 SELECT e.user_id,t.series_tmdb_id,t.season_number,count(e.score) rated_episodes,round(avg(e.score),2) score
 FROM entries e JOIN titles t ON t.id=e.title_id WHERE t.kind='episode' AND e.score IS NOT NULL
 GROUP BY e.user_id,t.series_tmdb_id,t.season_number;
CREATE VIEW series_scores AS
 SELECT e.user_id,t.series_tmdb_id,count(e.score) rated_episodes,round(avg(e.score),2) score
 FROM entries e JOIN titles t ON t.id=e.title_id WHERE t.kind='episode' AND e.score IS NOT NULL
 GROUP BY e.user_id,t.series_tmdb_id;

-- ===== Esquema existente: 004_estadisticas_planes.sql =====

SET LOCAL search_path = cinepollis, public;
ALTER TABLE users ADD COLUMN public_history boolean NOT NULL DEFAULT true;
CREATE FUNCTION today_mx() RETURNS date LANGUAGE sql STABLE AS $$
 SELECT (current_timestamp AT TIME ZONE 'America/Mexico_City')::date
$$;
CREATE TABLE movie_views (
 user_id uuid REFERENCES users ON DELETE CASCADE,
 title_id bigint REFERENCES titles,
 day date NOT NULL DEFAULT today_mx(),
 personal boolean NOT NULL DEFAULT true,
 PRIMARY KEY(user_id,title_id,day)
);
CREATE INDEX movie_views_calendar ON movie_views(user_id,day DESC);
-- Una fecha comprobable por entrada antigua; no se inventan repeticiones.
INSERT INTO movie_views(user_id,title_id,day)
SELECT e.user_id,e.title_id,(e.watched_at AT TIME ZONE 'America/Mexico_City')::date
FROM entries e JOIN titles t ON t.id=e.title_id WHERE e.watched_at IS NOT NULL AND t.kind='movie';

CREATE TABLE shared_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 sender uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 recipient uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('movie','tv')),
 state text NOT NULL DEFAULT 'invited' CHECK(state IN ('invited','vote','agreed','exhausted','complete','cancelled')),
 title_id bigint REFERENCES titles,
 sender_vote boolean NOT NULL DEFAULT false,
 recipient_vote boolean NOT NULL DEFAULT false,
 sender_seen date, recipient_seen date,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(sender<>recipient),
 CHECK(state NOT IN ('vote','agreed','complete') OR title_id IS NOT NULL),
 CHECK(state NOT IN ('agreed','complete') OR (sender_vote AND recipient_vote)),
 CHECK(state IN ('agreed','complete','cancelled') OR (sender_seen IS NULL AND recipient_seen IS NULL)),
 CHECK(state <> 'complete' OR (sender_seen IS NOT NULL AND recipient_seen IS NOT NULL))
);
CREATE UNIQUE INDEX one_open_plan ON shared_plans(least(sender,recipient),greatest(sender,recipient),kind)
WHERE state NOT IN ('complete','cancelled');
CREATE TABLE passed_titles (
 plan_id uuid REFERENCES shared_plans ON DELETE CASCADE, title_id bigint REFERENCES titles,
 PRIMARY KEY(plan_id,title_id)
);
CREATE FUNCTION sync_first_rating() RETURNS trigger LANGUAGE plpgsql SET search_path=cinepollis,public AS $$
BEGIN
 IF NEW.score IS NOT NULL AND NOT EXISTS(SELECT 1 FROM movie_views WHERE user_id=NEW.user_id AND title_id=NEW.title_id)
 AND EXISTS(SELECT 1 FROM titles WHERE id=NEW.title_id AND kind='movie') THEN
   INSERT INTO movie_views(user_id,title_id) VALUES(NEW.user_id,NEW.title_id) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER rating_view AFTER INSERT OR UPDATE OF score ON entries FOR EACH ROW EXECUTE FUNCTION sync_first_rating();

-- Para la API: día y hora determinados por el servidor. Serializar por película/usuario.
CREATE FUNCTION record_movie(u uuid,t bigint, via_plan uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SET search_path=cinepollis,public AS $$
DECLARE p shared_plans;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(u::text||':'||t::text,0));
 IF NOT EXISTS(SELECT 1 FROM titles WHERE id=t AND kind='movie') THEN RAISE EXCEPTION 'Se requiere película'; END IF;
 IF via_plan IS NOT NULL THEN
   SELECT * INTO STRICT p FROM shared_plans WHERE id=via_plan AND title_id=t AND kind='movie' AND u IN(sender,recipient) FOR UPDATE;
   IF p.state IN ('complete','agreed') AND (CASE WHEN u=p.sender THEN p.sender_seen ELSE p.recipient_seen END) IS NOT NULL THEN RETURN; END IF;
   IF p.state<>'agreed' THEN RAISE EXCEPTION 'Falta aceptar el título'; END IF;
   UPDATE shared_plans SET sender_seen=CASE WHEN sender=u THEN today_mx() ELSE sender_seen END,
     recipient_seen=CASE WHEN recipient=u THEN today_mx() ELSE recipient_seen END,
     state=CASE WHEN (sender=u AND recipient_seen IS NOT NULL) OR (recipient=u AND sender_seen IS NOT NULL) THEN 'complete' ELSE 'agreed' END,
     updated_at=now() WHERE id=via_plan;
 END IF;
 INSERT INTO movie_views VALUES(u,t,today_mx(),via_plan IS NULL)
 ON CONFLICT(user_id,title_id,day) DO UPDATE SET personal=movie_views.personal OR excluded.personal;
 INSERT INTO entries(user_id,title_id,watched_at,watchlist) VALUES(u,t,now(),false)
 ON CONFLICT(user_id,title_id) DO UPDATE SET watched_at=coalesce(entries.watched_at,excluded.watched_at),watchlist=false;
END $$;

CREATE FUNCTION undo_movie_today(u uuid,t bigint,via_plan uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SET search_path=cinepollis,public AS $$
DECLARE d date := today_mx(); personal_view boolean; linked boolean;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(u::text||':'||t::text,0));
 IF EXISTS(SELECT 1 FROM shared_plans WHERE state='complete' AND title_id=t AND
 ((sender=u AND sender_seen=d) OR (recipient=u AND recipient_seen=d))) THEN RAISE EXCEPTION 'Vista compartida protegida'; END IF;
 IF via_plan IS NOT NULL THEN
   UPDATE shared_plans SET sender_seen=CASE WHEN sender=u THEN NULL ELSE sender_seen END,
    recipient_seen=CASE WHEN recipient=u THEN NULL ELSE recipient_seen END, updated_at=now()
    WHERE id=via_plan AND title_id=t AND state='agreed' AND ((sender=u AND sender_seen=d) OR (recipient=u AND recipient_seen=d));
   IF NOT FOUND THEN RAISE EXCEPTION 'Esta confirmación no se puede retirar'; END IF;
 ELSE
   UPDATE movie_views SET personal=false WHERE user_id=u AND title_id=t AND day=d;
 END IF;
 SELECT personal INTO personal_view FROM movie_views WHERE user_id=u AND title_id=t AND day=d;
 SELECT EXISTS(SELECT 1 FROM shared_plans WHERE title_id=t AND state IN ('agreed','complete') AND
 ((sender=u AND sender_seen=d) OR (recipient=u AND recipient_seen=d))) INTO linked;
 IF personal_view OR linked THEN RETURN; END IF;
 DELETE FROM movie_views WHERE user_id=u AND title_id=t AND day=d;
 IF FOUND AND NOT EXISTS(SELECT 1 FROM movie_views WHERE user_id=u AND title_id=t) THEN
   IF EXISTS(SELECT 1 FROM entries WHERE user_id=u AND title_id=t AND score IS NOT NULL) THEN
     RAISE EXCEPTION 'Edita tu calificación antes de quitar la última vista';
   END IF;
   UPDATE entries SET watched_at=NULL WHERE user_id=u AND title_id=t;
 END IF;
END $$;

CREATE VIEW plan_candidates AS
 SELECT a.user_id AS viewer,b.user_id AS friend,a.title_id,t.kind
 FROM entries a JOIN entries b ON b.title_id=a.title_id AND b.user_id<>a.user_id
 JOIN titles t ON t.id=a.title_id WHERE a.watchlist AND b.watchlist AND a.watched_at IS NULL AND b.watched_at IS NULL AND t.kind IN ('movie','tv');

CREATE FUNCTION viewing_rank(period text,n bigint) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE period WHEN 'month' THEN CASE WHEN n>=25 THEN 'Platino' WHEN n>=18 THEN 'Oro' WHEN n>=10 THEN 'Plata' WHEN n>=5 THEN 'Bronce' END
 WHEN 'year' THEN CASE WHEN n>=300 THEN 'Platino' WHEN n>=210 THEN 'Oro' WHEN n>=120 THEN 'Plata' WHEN n>=60 THEN 'Bronce' END END
$$;
CREATE VIEW viewing_stats AS
 SELECT user_id,period,date_trunc(period,day::timestamp)::date AS starts_on,count(*) AS views,viewing_rank(period,count(*)) AS rank
 FROM movie_views CROSS JOIN (VALUES ('week'),('month'),('year')) periods(period)
 GROUP BY user_id,period,date_trunc(period,day::timestamp)::date;
CREATE VIEW annual_badges AS SELECT * FROM viewing_stats WHERE period='year' AND rank IS NOT NULL
 AND starts_on<date_trunc('year',today_mx()::timestamp)::date;
CREATE FUNCTION viewing_history(viewer uuid,profile uuid,from_day date,until_day date)
RETURNS TABLE(day date,title_id bigint,title text) LANGUAGE sql STABLE SET search_path=cinepollis,public AS $$
 SELECT v.day,t.id,t.title FROM movie_views v JOIN users u ON u.id=v.user_id JOIN titles t ON t.id=v.title_id
 WHERE u.id=profile AND (u.public_history OR u.id=viewer) AND v.day>=from_day AND v.day<until_day ORDER BY v.day DESC,t.title
$$;

-- ===== Esquema existente: 005_acceso_correo.sql =====

SET LOCAL search_path = cinepollis, public;

ALTER TABLE users
  ALTER COLUMN google_sub DROP NOT NULL,
  ADD COLUMN email text,
  ADD COLUMN password_hash text,
  ADD COLUMN email_verified_at timestamptz,
  ADD CONSTRAINT email_trimmed CHECK (email IS NULL OR (email = btrim(email) AND length(email) BETWEEN 3 AND 254)),
  ADD CONSTRAINT local_credentials CHECK ((email IS NULL) = (password_hash IS NULL)),
  ADD CONSTRAINT account_identity CHECK (google_sub IS NOT NULL OR email IS NOT NULL),
  ADD CONSTRAINT hash_algorithm CHECK (password_hash IS NULL OR password_hash LIKE '$argon2id$%'),
  ADD CONSTRAINT verification_requires_email CHECK (email_verified_at IS NULL OR email IS NOT NULL);
CREATE UNIQUE INDEX users_email_unique ON users(lower(email));

CREATE FUNCTION clear_email_verification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF lower(NEW.email) IS DISTINCT FROM lower(OLD.email) THEN
   NEW.email_verified_at := NULL;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER users_change_email BEFORE UPDATE OF email ON users
FOR EACH ROW EXECUTE FUNCTION clear_email_verification();

CREATE TABLE login_sessions (
 token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash)=32),
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
CREATE INDEX login_sessions_user ON login_sessions(user_id);
CREATE TABLE password_resets (
 token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash)=32),
 user_id uuid NOT NULL UNIQUE REFERENCES users ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);

-- ===== Esquema existente: 006_control_acceso.sql =====

-- Aplicar una vez después de 005_acceso_correo.sql.
-- Estas funciones se invocan exclusivamente desde el servidor.
SET LOCAL search_path = cinepollis, public;

ALTER TABLE users
  ADD COLUMN failed_login_attempts integer NOT NULL DEFAULT 0
    CHECK (failed_login_attempts BETWEEN 0 AND 5),
  ADD COLUMN login_blocked_until timestamptz;

ALTER TABLE login_sessions
  ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now(),
  ADD CONSTRAINT one_session_per_user UNIQUE (user_id);
-- Si existen varias sesiones por cuenta, la migración se revierte.
-- Antes de repetirla, el servidor debe cerrar esas sesiones.

CREATE FUNCTION cinepollis.register_login_failure(p_user_id uuid)
RETURNS timestamptz LANGUAGE plpgsql
SET search_path = cinepollis, pg_temp AS $$
DECLARE
  account users;
  checked_at timestamptz;
  attempts integer;
  blocked_until timestamptz;
BEGIN
  SELECT * INTO STRICT account FROM users WHERE id = p_user_id FOR UPDATE;
  checked_at := clock_timestamp();
  IF account.login_blocked_until > checked_at THEN
    RETURN account.login_blocked_until;
  END IF;
  attempts := CASE WHEN account.login_blocked_until IS NOT NULL
    THEN 1 ELSE account.failed_login_attempts + 1 END;
  IF attempts >= 5 THEN
    blocked_until := checked_at + interval '15 minutes';
  END IF;
  UPDATE users
    SET failed_login_attempts = attempts, login_blocked_until = blocked_until
    WHERE id = p_user_id;
  RETURN blocked_until;
END;
$$;

-- Llamar únicamente después de verificar la contraseña en el servidor.
CREATE FUNCTION cinepollis.start_login_session(
  p_user_id uuid, p_token_hash bytea, p_expires_at timestamptz
)
RETURNS TABLE (outcome text, retry_at timestamptz) LANGUAGE plpgsql
SET search_path = cinepollis, pg_temp AS $$
DECLARE
  account users;
  previous_session login_sessions;
  checked_at timestamptz;
BEGIN
  SELECT * INTO STRICT account FROM users WHERE id = p_user_id FOR UPDATE;
  checked_at := clock_timestamp();
  IF account.login_blocked_until > checked_at THEN
    RETURN QUERY SELECT 'blocked'::text, account.login_blocked_until;
    RETURN;
  END IF;
  IF p_token_hash IS NULL OR octet_length(p_token_hash) <> 32
    OR p_expires_at IS NULL OR p_expires_at <= checked_at THEN
    RAISE EXCEPTION 'Token o vencimiento de sesión inválido';
  END IF;
  -- La contraseña correcta reinicia el contador, incluso si hay otra sesión.
  UPDATE users SET failed_login_attempts = 0, login_blocked_until = NULL
    WHERE id = p_user_id;
  SELECT * INTO previous_session FROM login_sessions WHERE user_id = p_user_id;
  IF previous_session.expires_at > checked_at
    AND previous_session.last_seen_at > checked_at - interval '5 minutes' THEN
    RETURN QUERY SELECT 'session_active'::text, NULL::timestamptz;
    RETURN;
  END IF;
  DELETE FROM login_sessions WHERE user_id = p_user_id;
  INSERT INTO login_sessions(token_hash, user_id, expires_at, last_seen_at)
    VALUES(p_token_hash, p_user_id, p_expires_at, checked_at);
  RETURN QUERY SELECT 'created'::text, NULL::timestamptz;
END;
$$;

-- Validar cada petición protegida usando el digest del token de su cookie.
CREATE FUNCTION cinepollis.touch_login_session(p_token_hash bytea)
RETURNS uuid LANGUAGE plpgsql
SET search_path = cinepollis, pg_temp AS $$
DECLARE
  session_account_id uuid;
  checked_at timestamptz;
BEGIN
  SELECT user_id INTO session_account_id FROM login_sessions WHERE token_hash = p_token_hash;
  IF session_account_id IS NULL THEN RETURN NULL; END IF;
  -- Mismo bloqueo que usa el inicio de sesión para resolver accesos simultáneos.
  PERFORM 1 FROM users WHERE id = session_account_id FOR UPDATE;
  checked_at := clock_timestamp();
  UPDATE login_sessions SET last_seen_at = checked_at
    WHERE token_hash = p_token_hash AND expires_at > checked_at
    RETURNING user_id INTO session_account_id;
  RETURN session_account_id;
END;
$$;

REVOKE ALL ON FUNCTION cinepollis.register_login_failure(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION cinepollis.start_login_session(uuid, bytea, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION cinepollis.touch_login_session(bytea) FROM PUBLIC;

-- ===== Esquema existente: 007_proteccion_supabase.sql =====

-- Protección aplicada en Supabase al instalar el esquema privado del servidor.
ALTER TABLE cinepollis.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE cinepollis.follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE cinepollis.titles ENABLE ROW LEVEL SECURITY;
ALTER TABLE cinepollis.entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE cinepollis.activity_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE cinepollis.movie_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE cinepollis.shared_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE cinepollis.passed_titles ENABLE ROW LEVEL SECURITY;
ALTER TABLE cinepollis.login_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cinepollis.password_resets ENABLE ROW LEVEL SECURITY;

-- ===== Esquema existente: 009_presentacion_titulos.sql =====

-- Metadatos obtenidos por el servidor desde TMDb para reconstruir las tarjetas.
ALTER TABLE cinepollis.titles ADD COLUMN presentation jsonb NOT NULL DEFAULT '{}';

-- ===== Esquema existente: 010_privacidad_social.sql =====

-- Aplicar una vez después de 009_presentacion_titulos.sql. No borra datos.
CREATE FUNCTION cinepollis.publish_history_privacy() RETURNS trigger
LANGUAGE plpgsql SET search_path=cinepollis,pg_temp AS $$
BEGIN
  -- Reproyectar tanto al ocultar como al volver a publicar el historial.
  INSERT INTO activity_outbox(entry_id,payload)
  SELECT e.id,jsonb_build_object(
    'entryId',e.id,'userId',NEW.id,'titleId',t.id::text,
    'title',jsonb_build_object('kind',t.kind,'tmdbId',t.tmdb_id,'name',t.title,
      'seriesTmdbId',t.series_tmdb_id,'seasonNumber',t.season_number,'episodeNumber',t.episode_number,
      'posterPath',t.poster_path,'backdropPath',t.backdrop_path))
  FROM entries e JOIN titles t ON t.id=e.title_id
  WHERE e.user_id=NEW.id AND e.score IS NOT NULL;
  RETURN NULL;
END;
$$;
CREATE TRIGGER users_publish_privacy AFTER UPDATE OF public_history ON cinepollis.users
FOR EACH ROW WHEN (OLD.public_history IS DISTINCT FROM NEW.public_history)
EXECUTE FUNCTION cinepollis.publish_history_privacy();

-- ===== Esquema existente: 011_calificaciones_temporada.sql =====

-- Aplicar una vez después de 010. Requiere al propietario de tablas y vistas.
-- Conserva todas las entradas y las notas de episodios existentes.
SET LOCAL lock_timeout='5s';
SET LOCAL search_path=cinepollis,public;

ALTER TABLE titles DROP CONSTRAINT titles_kind_check;
ALTER TABLE titles ADD CONSTRAINT titles_kind_check CHECK(kind IN ('movie','tv','season','episode'));
ALTER TABLE titles DROP CONSTRAINT titles_check;
ALTER TABLE titles ADD CONSTRAINT titles_check CHECK(
 (kind='episode' AND series_tmdb_id IS NOT NULL AND season_number IS NOT NULL AND episode_number IS NOT NULL
  AND series_tmdb_id>0 AND season_number>=0 AND episode_number>0)
 OR (kind='season' AND series_tmdb_id IS NOT NULL AND season_number IS NOT NULL
  AND series_tmdb_id>0 AND season_number>=0 AND episode_number IS NULL)
 OR (kind IN ('movie','tv') AND series_tmdb_id IS NULL AND season_number IS NULL AND episode_number IS NULL)
);
CREATE UNIQUE INDEX unique_season_position ON titles(series_tmdb_id,season_number) WHERE kind='season';

-- La nota general es respaldo; los episodios calificados determinan el promedio.
CREATE OR REPLACE VIEW season_scores AS
 SELECT e.user_id,t.series_tmdb_id,t.season_number,
 count(e.score) FILTER(WHERE t.kind='episode') AS rated_episodes,
 coalesce(round(avg(e.score) FILTER(WHERE t.kind='episode'),2),
          max(e.score) FILTER(WHERE t.kind='season')) AS score,
 max(e.score) FILTER(WHERE t.kind='season') AS general_score
 FROM entries e JOIN titles t ON t.id=e.title_id
 WHERE t.kind IN ('season','episode') AND e.score IS NOT NULL
 GROUP BY e.user_id,t.series_tmdb_id,t.season_number;

-- Conserva el peso de cada episodio; usa una nota general solo donde no hay episodios calificados.
CREATE OR REPLACE VIEW series_scores AS
 SELECT e.user_id,t.series_tmdb_id,
 count(e.score) FILTER(WHERE t.kind='episode') AS rated_episodes,
 round(avg(e.score),2) AS score
 FROM entries e JOIN titles t ON t.id=e.title_id
 WHERE e.score IS NOT NULL AND (
   t.kind='episode' OR (t.kind='season' AND NOT EXISTS(
     SELECT 1 FROM entries ep JOIN titles et ON et.id=ep.title_id
     WHERE ep.user_id=e.user_id AND ep.score IS NOT NULL AND et.kind='episode'
       AND et.series_tmdb_id=t.series_tmdb_id AND et.season_number=t.season_number
   ))
 )
 GROUP BY e.user_id,t.series_tmdb_id;

-- Las notas generales no suman episodios vistos ni duplican las notas de sus episodios.
CREATE OR REPLACE VIEW profile_stats AS
 WITH rated AS (
   SELECT e.id,e.user_id,e.watched_at,e.score,t.kind,
   (t.kind<>'season' OR NOT EXISTS(
     SELECT 1 FROM entries ep JOIN titles et ON et.id=ep.title_id
     WHERE ep.user_id=e.user_id AND ep.score IS NOT NULL AND et.kind='episode'
       AND et.series_tmdb_id=t.series_tmdb_id AND et.season_number=t.season_number
   )) AS contributes
   FROM entries e JOIN titles t ON t.id=e.title_id
 )
 SELECT u.id AS user_id,
 (SELECT count(*) FROM follows f WHERE f.followed_id=u.id) AS followers,
 (SELECT count(*) FROM follows f WHERE f.follower_id=u.id) AS following,
 count(e.id) FILTER(WHERE e.kind='movie' AND e.watched_at IS NOT NULL) AS movies_watched,
 count(e.id) FILTER(WHERE e.kind='episode' AND e.watched_at IS NOT NULL) AS episodes_watched,
 count(e.score) FILTER(WHERE e.contributes) AS ratings_count,
 round(avg(e.score) FILTER(WHERE e.contributes),2) AS average_score
 FROM users u LEFT JOIN rated e ON e.user_id=u.id GROUP BY u.id;


-- ===== Esquema existente: 012_calificaciones_serie.sql =====

-- Permite la nota directa de una serie sin cambiar el promedio de sus partes.
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION cinepollis.prepare_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id OR NEW.user_id<>OLD.user_id OR NEW.title_id<>OLD.title_id THEN
   RAISE EXCEPTION 'La identidad de la entrada es inmutable';
  END IF;
  NEW.first_rated_at := OLD.first_rated_at;
 END IF;
 IF NEW.score IS NOT NULL THEN
  NEW.first_rated_at := COALESCE(NEW.first_rated_at,now());
  NEW.watched_at := COALESCE(NEW.watched_at,now());
  NEW.watchlist := false;
 ELSE
  NEW.review := ''; NEW.spoiler := false;
 END IF;
 NEW.updated_at := now();
 RETURN NEW;
END $$;


-- ===== Nueva migracion LOCAL: 013_compras_simuladas.sql =====

-- Propuesta de migracion LOCAL, despues de 012_calificaciones_serie.sql.
-- Se entrega aparte para conservar el historial de migraciones del proyecto.
-- Ya esta incluida en 01_esquema_completo_local.sql: NO ejecutar ambos.
-- Alcance: compra individual de peliculas digitales, una unidad por titulo.
-- Moneda: MXN. Precios de demostracion, sin cobros ni datos de tarjetas.
-- La API futura debe tomar user_id de la sesion, nunca del cliente.
SET LOCAL search_path = cinepollis, public;

DO $local_guard$
BEGIN
  IF current_database() <> 'cinepollis' THEN
    RAISE EXCEPTION 'Ejecuta este archivo solo en cinepollis';
  END IF;
  IF inet_server_addr() IS NOT NULL
     AND inet_server_addr() NOT IN ('127.0.0.1'::inet, '::1'::inet) THEN
    RAISE EXCEPTION 'Conecta al PostgreSQL de tu laptop por localhost';
  END IF;
END
$local_guard$;

-- La FK compuesta garantiza que solo se vendan titulos de tipo movie.
ALTER TABLE titles ADD CONSTRAINT titles_id_kind_unique UNIQUE (id, kind);

CREATE TABLE products (
  title_id bigint PRIMARY KEY,
  kind text NOT NULL DEFAULT 'movie' CHECK (kind = 'movie'),
  unit_price numeric(10,2) NOT NULL CHECK (unit_price > 0),
  currency text NOT NULL DEFAULT 'MXN' CHECK (currency = 'MXN'),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (title_id, kind) REFERENCES titles(id, kind) ON DELETE RESTRICT
);

CREATE TABLE carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cart_items (
  cart_id uuid NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  title_id bigint NOT NULL REFERENCES products(title_id) ON DELETE RESTRICT,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cart_id, title_id)
);
CREATE INDEX cart_items_title ON cart_items(title_id);

CREATE TABLE purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  idempotency_key uuid NOT NULL,
  status text NOT NULL DEFAULT 'completed' CHECK (status = 'completed'),
  payment_method text NOT NULL DEFAULT 'simulated' CHECK (payment_method = 'simulated'),
  currency text NOT NULL DEFAULT 'MXN' CHECK (currency = 'MXN'),
  total_amount numeric(12,2) NOT NULL CHECK (total_amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX purchases_user_history ON purchases(user_id, created_at DESC, id);

CREATE TABLE purchase_items (
  purchase_id uuid NOT NULL REFERENCES purchases(id) ON DELETE RESTRICT,
  title_id bigint NOT NULL REFERENCES titles(id) ON DELETE RESTRICT,
  title_snapshot text NOT NULL CHECK (length(btrim(title_snapshot)) > 0),
  unit_price numeric(10,2) NOT NULL CHECK (unit_price > 0),
  PRIMARY KEY (purchase_id, title_id)
);
CREATE INDEX purchase_items_title ON purchase_items(title_id);

-- Crea toda la compra y vacia el carrito en una sola transaccion.
-- Usar una misma clave UUID para reintentar la MISMA compra.
-- Una compra diferente debe usar otra clave UUID.
-- Los importes siempre se leen de products; la API no recibe el total como verdad.
CREATE FUNCTION simulate_checkout(p_user_id uuid, p_idempotency_key uuid)
RETURNS uuid LANGUAGE plpgsql
SET search_path = cinepollis, pg_temp AS $$
DECLARE
  selected_cart uuid;
  purchase_id_result uuid;
  purchase_total numeric(12,2);
BEGIN
  IF p_user_id IS NULL OR p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'Se requieren usuario y clave de compra';
  END IF;

  -- Serializar por cuenta evita compras simultaneas del mismo carrito.
  PERFORM 1 FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La cuenta no existe'; END IF;

  SELECT id INTO purchase_id_result FROM purchases
  WHERE user_id = p_user_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN RETURN purchase_id_result; END IF;

  SELECT id INTO selected_cart FROM carts WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El carrito esta vacio'; END IF;

  -- La API de agregar/quitar productos tambien debe bloquear la fila carts
  -- con FOR UPDATE dentro de su transaccion, antes de modificar cart_items.
  PERFORM 1 FROM cart_items WHERE cart_id = selected_cart FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El carrito esta vacio'; END IF;

  -- Mantener precios, disponibilidad y nombres estables durante el checkout.
  PERFORM p.title_id FROM products p
    JOIN cart_items ci ON ci.title_id = p.title_id
    JOIN titles t ON t.id = p.title_id
    WHERE ci.cart_id = selected_cart ORDER BY p.title_id FOR SHARE OF p, t;

  IF EXISTS (
    SELECT 1 FROM cart_items ci JOIN products p ON p.title_id = ci.title_id
    WHERE ci.cart_id = selected_cart AND NOT p.active
  ) THEN
    RAISE EXCEPTION 'Hay peliculas que ya no estan disponibles';
  END IF;

  SELECT sum(p.unit_price) INTO purchase_total
    FROM cart_items ci JOIN products p ON p.title_id = ci.title_id
    WHERE ci.cart_id = selected_cart;

  INSERT INTO purchases(user_id, idempotency_key, total_amount)
    VALUES (p_user_id, p_idempotency_key, purchase_total)
    RETURNING id INTO purchase_id_result;

  INSERT INTO purchase_items(purchase_id, title_id, title_snapshot, unit_price)
    SELECT purchase_id_result, p.title_id, t.title, p.unit_price
    FROM cart_items ci JOIN products p ON p.title_id = ci.title_id
    JOIN titles t ON t.id = p.title_id WHERE ci.cart_id = selected_cart;

  DELETE FROM cart_items WHERE cart_id = selected_cart;
  RETURN purchase_id_result;
END;
$$;

-- Usa el propietario local del esquema para la conexion de desarrollo.
-- Un rol diferente necesita permisos y politicas antes de usar estas tablas.
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON FUNCTION simulate_checkout(uuid, uuid) FROM PUBLIC;

CREATE VIEW purchase_history AS
  SELECT p.user_id, p.id AS purchase_id, p.created_at, p.status,
         p.payment_method, p.currency, p.total_amount,
         pi.title_id, pi.title_snapshot, pi.unit_price
  FROM purchases p JOIN purchase_items pi ON pi.purchase_id = p.id;

-- La API de historial DEBE filtrar WHERE user_id = $1 con el ID de sesion.
-- Esta vista no sustituye la autorizacion del backend.
-- Las compras no califican peliculas ni publican actividad en MongoDB.

-- ===== Nueva migracion LOCAL: 014_actividad_solo_postgres.sql =====

-- Cinepollis LOCAL: calificaciones, criticas y Actividad solo en PostgreSQL.
-- Si ya ejecutaste la primera version de 01_esquema_completo_local.sql,
-- ejecuta SOLO esta migracion sobre cinepollis.
-- La version nueva de 01 ya la incluye: no es necesario repetirla.
-- No copia datos de Supabase/Atlas ni abre conexiones a otros servicios.
SET LOCAL search_path = cinepollis, public;
SET LOCAL lock_timeout = '5s';

DO $local_guard$
BEGIN
  IF current_database() <> 'cinepollis' THEN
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


-- ===== 015_tarjetas_simuladas.sql =====
-- Tarjetas de PRUEBA por usuario. Aplicar una vez después de 014.
-- Conserva compras y usuarios existentes. No almacena PAN completo ni CVV.
SET LOCAL search_path = cinepollis, public;
SET LOCAL lock_timeout = '5s';
DO $local_guard$
BEGIN
  IF current_database() <> 'cinepollis' AND current_database() !~ '^cinepollis_test_[a-z0-9_]+$' THEN
    RAISE EXCEPTION 'Usa la base local cinepollis o una base local de pruebas';
  END IF;
  IF inet_server_addr() IS NOT NULL AND inet_server_addr() NOT IN ('127.0.0.1'::inet,'::1'::inet) THEN
    RAISE EXCEPTION 'La migración es exclusivamente local';
  END IF;
END;
$local_guard$;

CREATE TABLE payment_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  demo_card_code text NOT NULL,
  brand text NOT NULL,
  last4 text NOT NULL,
  holder_name text NOT NULL CHECK (length(btrim(holder_name)) BETWEEN 2 AND 60),
  label text NOT NULL DEFAULT 'Mi tarjeta' CHECK (length(btrim(label)) BETWEEN 1 AND 30),
  expiry_month smallint NOT NULL CHECK (expiry_month BETWEEN 1 AND 12),
  expiry_year smallint NOT NULL CHECK (expiry_year BETWEEN 2000 AND 2200),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (user_id,id),
  CHECK (
    (demo_card_code='visa' AND brand='Visa' AND last4='4242') OR
    (demo_card_code='mastercard' AND brand='Mastercard' AND last4='4444') OR
    (demo_card_code='visa_debit' AND brand='Visa' AND last4='5556') OR
    (demo_card_code='mastercard_debit' AND brand='Mastercard' AND last4='8210')
  )
);
CREATE INDEX payment_cards_owner ON payment_cards(user_id,created_at DESC,id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX payment_cards_unique_active ON payment_cards(user_id,demo_card_code,holder_name,expiry_month,expiry_year)
  WHERE deleted_at IS NULL;
ALTER TABLE payment_cards ENABLE ROW LEVEL SECURITY;

ALTER TABLE purchases
  ADD COLUMN payment_card_id uuid,
  ADD COLUMN payment_card_snapshot jsonb,
  ADD CONSTRAINT purchase_card_owner FOREIGN KEY(user_id,payment_card_id)
    REFERENCES payment_cards(user_id,id) ON DELETE RESTRICT,
  ADD CONSTRAINT payment_card_snapshot_safe CHECK (
    payment_card_snapshot IS NULL OR (
      jsonb_typeof(payment_card_snapshot)='object'
      AND payment_card_snapshot ?& ARRAY['brand','last4','label']
      AND payment_card_snapshot - ARRAY['brand','last4','label'] = '{}'::jsonb
      AND jsonb_typeof(payment_card_snapshot->'brand')='string'
      AND jsonb_typeof(payment_card_snapshot->'last4')='string'
      AND jsonb_typeof(payment_card_snapshot->'label')='string'
      AND payment_card_snapshot->>'brand' IN ('Visa','Mastercard')
      AND payment_card_snapshot->>'last4' ~ '^[0-9]{4}$'
      AND length(payment_card_snapshot->>'label') BETWEEN 1 AND 30
    )
  ),
  ADD CONSTRAINT payment_card_snapshot_pair CHECK ((payment_card_id IS NULL)=(payment_card_snapshot IS NULL));
COMMENT ON TABLE payment_cards IS 'Metadatos de tarjetas ficticias; no contiene números completos ni CVV.';

COMMIT;

-- Comprobacion: deben aparecer las tablas del proyecto y las cinco de compras.
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'cinepollis' AND table_type = 'BASE TABLE'
ORDER BY table_name;

-- No crea cuentas: registralas desde la pagina con la conexion local configurada.
-- TMDb sigue siendo el catalogo; registrar en products solo peliculas a la venta.
-- Para preparar un producto, el backend guarda primero su titulo en titles
-- y luego INSERT INTO cinepollis.products(title_id,unit_price) VALUES ($1,$2).
-- En compras individuales digitales no hay cantidades: un titulo por linea.
-- Los nombres y precios se copian a purchase_items para conservar el historial.
-- Quedan pendientes las rutas HTTP y las pantallas de carrito/compra/historial.
-- Calificaciones y criticas ya se guardan en entries. public_activity permite
-- leer la Actividad directamente desde PostgreSQL, respetando public_history.
-- Falta adaptar el backend actual para que no use MongoDB en ninguna ruta.
-- activity_outbox se conserva sin nuevas escrituras automaticas; no requiere MongoDB.
