-- Aplicar una vez después de 010. Requiere al propietario de tablas y vistas.
-- Conserva todas las entradas y las notas de episodios existentes.
BEGIN;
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

COMMIT;
