-- Permite la nota directa de una serie sin cambiar el promedio de sus partes.
BEGIN;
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

COMMIT;
