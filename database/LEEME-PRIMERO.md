> Esta rama usa solo PostgreSQL local y compras simuladas. Consulta [la guía vigente](BACKEND-LOCAL-COMPRAS.md). Las referencias anteriores a Supabase/Atlas corresponden a la versión compartida previa.

# Cinepollis · Entrega v3

Instalación nueva: ejecutar database/postgresql/instalar.sql con psql y ON_ERROR_STOP=1. Incluye 001, 004, 005, 006, 007, 009, 010, 011 y 012. La migración 008 requiere los roles específicos del equipo. En Atlas ejecutar mongodb/001_atlas.js. El script SQL 002 carga datos ficticios opcionales y 003 contiene ejemplos de consultas.

Si ya instalaste v2 (incluida la migración 004), ejecutar solo 005. Si instalaste únicamente 001, ejecutar 004 y después 005. Aplicar cada migración una sola vez.

## Acceso desde Cinepollis

El servidor registra username, display_name, email y password_hash generado mediante Argon2id. Validar el formato del correo y buscar la cuenta con lower(email)=lower($1). Los perfiles anteriores conservan su ID y sus relaciones. Para habilitarles acceso local hace falta verificar la identidad antes de asignar sus credenciales. La API pública de perfiles debe seleccionar explícitamente campos públicos.

email_verified_at empieza vacío. La primera versión permite iniciar sesión en ese estado. El envío de enlaces de verificación y el almacenamiento de sus tokens se incorporarán en una fase posterior.

El backend genera tokens aleatorios de sesión y recuperación, guarda solo su digest SHA-256 y comprueba el vencimiento. Entrega la sesión en una cookie HttpOnly y Secure en producción. Para cerrar sesión elimina su fila. Para recuperar, consume el token mediante DELETE con filtro de vigencia y RETURNING user_id, cambia el hash de contraseña e invalida las sesiones del usuario en la misma transacción. La entrega incluye el esquema; el backend y el servicio de correo se conectan por separado.

PostgreSQL guarda cuentas, listas, notas, planes y visualizaciones. MongoDB Atlas almacena la proyección de actividad pública. Las instrucciones de planes y estadísticas se encuentran en GUIA-PLANES-v2.md. ENTREGA.md documenta la primera versión; esta guía sustituye su propuesta de acceso con Google.

## Actualización social

Si ya está instalada 009, aplicar solo 010_privacidad_social.sql una vez. No repetir el instalador sobre una base existente. Esta migración encola cambios de privacidad para la actividad pública. La configuración del servidor y sus rutas están documentadas en README.md.

## Calificaciones por temporada

Si la base ya tiene 010, el propietario de las tablas y vistas debe ejecutar
011_calificaciones_temporada.sql una sola vez. No repetir el instalador.
Es una migración transaccional: conserva entradas y notas anteriores, amplía
los tipos de titles para admitir season y añade un índice único por serie y
temporada. No crea cuentas ni altera contraseñas, roles o credenciales.

La nota general se guarda como una entrada individual de temporada. La vista
season_scores usa esa nota cuando no hay episodios calificados y, si los hay,
calcula su media sin contar la nota general otra vez. general_score permite
consultar el respaldo conservado. series_scores y profile_stats aplican la
misma regla para evitar duplicaciones. Calificar una temporada no marca
automáticamente sus episodios como vistos.

El rol de ejecución de Express sigue usando sus permisos de lectura y
escritura sobre las tablas existentes. Para aplicar 011 no basta con conceder
CREATE en el esquema: hay que usar al propietario de las tablas y vistas
(o un administrador con permisos equivalentes). La API informa si esta
capacidad está instalada y mantiene la calificación por episodio disponible
mientras la migración esté pendiente.

### Nota directa de series

En bases existentes, el propietario de la función debe aplicar `postgresql/012_calificaciones_serie.sql` después de 011. La nota directa se guarda en la entrada de la serie. Las vistas de promedio por temporada y serie conservan el cálculo existente.
