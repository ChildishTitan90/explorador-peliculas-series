-- Solo instalaciones NUEVAS: psql -v ON_ERROR_STOP=1 -d cinepollis -f database/postgresql/instalar.sql
-- Las rutas son relativas a este archivo. No incluye datos ficticios ni roles del equipo.
\set ON_ERROR_STOP on
\ir 001_schema.sql
\ir 004_estadisticas_planes.sql
\ir 005_acceso_correo.sql
\ir 006_control_acceso.sql
\ir 007_proteccion_supabase.sql
\ir 009_presentacion_titulos.sql
\ir 010_privacidad_social.sql
\ir 011_calificaciones_temporada.sql
\ir 012_calificaciones_serie.sql
\ir 013_compras_simuladas.sql
\ir 014_actividad_solo_postgres.sql
\ir 015_tarjetas_simuladas.sql
