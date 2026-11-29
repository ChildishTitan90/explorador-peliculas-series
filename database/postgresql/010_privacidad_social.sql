-- Aplicar una vez después de 009_presentacion_titulos.sql. No borra datos.
BEGIN;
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
COMMIT;
