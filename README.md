# Cinepollis — Explorador de películas y series

Proyecto iniciado en el **Tema 3: Programación del lado del cliente — Manejo de frameworks** y ampliado con un backend de Node.js y Express para la Unidad 4.

Cinepollis es una aplicación web que permite explorar películas y series, buscar títulos, consultar sus detalles y organizar colecciones personales.

- [Aplicación publicada](https://explorador-peliculas-series.vercel.app/)
- [Repositorio en GitHub](https://github.com/ChildishTitan90/explorador-peliculas-series)

## 1. Objetivo

Aplicar los conceptos de componentes, comunicación mediante propiedades, manejo de estado, eventos y renderizado dinámico utilizando React.

La aplicación utiliza arreglos de objetos obtenidos de The Movie Database (TMDb). Aunque la actividad permite utilizar datos locales y no exige consumir una API, se incorporó este servicio para mostrar un catálogo actualizado.

## 2. Tecnologías utilizadas

| Tecnología | Uso en el proyecto |
|---|---|
| React 19 | Construcción de componentes y actualización de la interfaz. |
| React DOM | Renderizado de la aplicación en el navegador. |
| Vite 8 | Servidor de desarrollo y generación de la versión de producción. |
| Node.js y Express 5 | Rutas HTTP del backend y respuestas JSON. |
| PostgreSQL en Supabase | Cuentas, sesiones, listas y calificaciones persistentes. |
| MongoDB Atlas | Proyección de la actividad pública. |
| JavaScript y JSX | Lógica, eventos y estructura de los componentes. |
| CSS | Diseño visual y adaptación a diferentes pantallas. |
| Fetch API | Consultas HTTP a TMDb. |
| localStorage | Persistencia de las colecciones en el navegador. |
| ESLint | Revisión estática del código. |
| Git y GitHub | Control de versiones y colaboración. |
| Vercel | Publicación del sitio. |

React permite dividir la interfaz en componentes reutilizables y actualizar lo mostrado cuando cambia el estado. Estos conceptos se describen en la [documentación oficial de React](https://es.react.dev/learn).

El proyecto utiliza un backend de Node.js con Express. Los datos privados y las operaciones de las cuentas se procesan en el servidor; React presenta sus respuestas. Las conexiones a PostgreSQL y MongoDB permanecen en el backend.

## 3. Instalación de Node.js y npm

Para preparar el entorno en Windows:

1. Acceder a la [página oficial de Node.js](https://nodejs.org/en/download).
2. Descargar una versión LTS compatible con Vite.
3. Ejecutar el instalador de Windows y conservar la instalación de npm.
4. Abrir nuevamente la terminal o Visual Studio Code.
5. Comprobar la instalación:

```powershell
node --version
npm --version
```

Ambos comandos deben mostrar su número de versión. npm permite instalar las dependencias y ejecutar los comandos definidos en `package.json`.

En el entorno revisado se detectaron Node.js `24.9.0` y npm `11.17.0`.

## 4. Creación de un proyecto con React y Vite

El procedimiento para crear la estructura inicial con la plantilla de React y JavaScript es:

```powershell
npm create vite@latest cinepollis -- --template react
cd cinepollis
npm install
npm run dev
```

La plantilla configura React, Vite y los archivos iniciales. Este procedimiento está basado en la [guía oficial de Vite](https://vite.dev/guide/).

Estos comandos corresponden a la creación de un proyecto nuevo. Para ejecutar el repositorio existente se utiliza el procedimiento de la siguiente sección.

## 5. Instalación y ejecución del repositorio

### Descargar el proyecto

```powershell
git clone https://github.com/ChildishTitan90/explorador-peliculas-series.git
cd explorador-peliculas-series
npm ci
```

`npm ci` instala las versiones registradas en `package-lock.json`.

### Configurar el acceso a TMDb

Crear una cuenta en [TMDb](https://www.themoviedb.org/) y obtener una credencial desde la configuración de API.

En la raíz del proyecto, junto a `package.json`, crear un archivo `.env` a partir de `.env.example`.

Configurar una clave de API:

```env
VITE_TMDB_API_KEY=TU_CLAVE_DE_TMDB
```

Como alternativa, el servicio principal también admite un token de lectura:

```env
VITE_TMDB_READ_TOKEN=TU_TOKEN_DE_LECTURA
```

TMDb admite autenticación mediante el parámetro `api_key` o mediante un token Bearer en el encabezado `Authorization`. Si se configura el token, el servicio principal le da prioridad. [Documentación de autenticación](https://developer.themoviedb.org/docs/authentication-application).

El archivo `.env` está excluido del repositorio mediante `.gitignore`. Sin embargo, las variables con prefijo `VITE_` se incorporan al código del navegador y no deben considerarse secretos protegidos. [Documentación de variables de entorno](https://vite.dev/guide/env-and-mode).

### Iniciar el servidor

```powershell
npm run dev
```

Abrir la dirección indicada en la terminal, normalmente:

[http://localhost:5173](http://localhost:5173)

Si se modifica `.env`, reiniciar el servidor para cargar los nuevos valores.

## 6. Comandos disponibles

| Comando | Función |
|---|---|
| `npm run dev` | Iniciar la interfaz con Vite. |
| `npm run dev:server` | Iniciar el backend de Express. |
| `npm run test:server` | Ejecutar las pruebas de rutas HTTP y sincronización de actividad. |
| `npm run build` | Generar la versión de producción en `dist/`. |
| `npm run preview` | Revisar localmente la versión compilada. |
| `npm run lint` | Revisar el código con ESLint. |

Para revisar la compilación:

```powershell
npm run build
npm run preview
```

`preview` permite comprobar el resultado de producción localmente.

## 7. Estructura del proyecto

```text
cinepollis/
├── public/
│   ├── images/
│   ├── favicon.svg
│   └── icons.svg
├── src/
│   ├── application/
│   │   ├── controllers.jsx
│   │   ├── useAppController.js
│   │   └── useResource.js
│   ├── components/
│   │   ├── Icon.jsx
│   │   ├── ModalView.jsx
│   │   └── ui.jsx
│   ├── presentation/
│   │   └── moviePresentation.js
│   ├── screens/
│   │   ├── HomeScreen.jsx
│   │   ├── CatalogScreen.jsx
│   │   ├── CollectionScreen.jsx
│   │   ├── DetailScreen.jsx
│   │   └── SeasonScreen.jsx
│   ├── services/
│   │   ├── interfaceApi.js
│   │   └── movieService.js
│   ├── App.jsx
│   ├── App.css
│   ├── index.css
│   └── main.jsx
├── .env.example
├── index.html
├── package.json
├── package-lock.json
├── eslint.config.js
└── vite.config.js
```

## 8. Componentes y responsabilidades

| Componente o módulo | Responsabilidad |
|---|---|
| `App` | Organizar la navegación, las pantallas y las ventanas modales. |
| `HomeScreen` | Mostrar el carrusel y las recomendaciones del inicio. |
| `CatalogScreen` | Presentar búsqueda, filtros, tarjetas y paginación. |
| `CollectionScreen` | Mostrar favoritos, pendientes y títulos vistos. |
| `DetailScreen` | Presentar sinopsis, año, duración o temporadas y acciones. |
| `SeasonScreen` | Mostrar los episodios de una temporada. |
| `Card` | Representar una película o serie mediante una tarjeta. |
| `Grid` | Generar una cuadrícula de tarjetas desde un arreglo. |
| `Search` | Capturar el texto y activar la búsqueda. |
| `Status` | Mostrar carga, errores y opciones de reintento. |
| `ModalView` | Mostrar el tráiler o el enlace para compartir. |
| `Brand`, `Button`, `Heading`, `Icon` | Reutilizar elementos comunes de la interfaz. |

Los controladores de `controllers.jsx` obtienen y preparan los datos. Las pantallas reciben esos datos y las funciones de interacción mediante **props**.

Por ejemplo:

```jsx
<Grid items={items} saved={saved} toggle={toggle} />
```

`items` contiene las historias, `saved` representa las colecciones y `toggle` permite agregar o retirar un título.

## 9. Estado, eventos y renderizado dinámico

La aplicación utiliza:

- **`useState`:** texto de búsqueda, filtros, paginación, selección del carrusel y colecciones.
- **`useEffect`:** consultas, temporizadores, persistencia y escucha de cambios de navegación.
- **`useRef`:** referencias a elementos y temporizadores.
- **`useCallback`:** mantener estable la función utilizada por el buscador.

Los eventos `onClick`, `onChange` y `onSubmit` conectan las acciones del usuario con cambios de estado.

Las tarjetas se generan con `map()` y los filtros se aplican con `filter()`. Cada elemento utiliza una clave que combina su tipo e identificador, por ejemplo `movie:157336`.

Cuando cambia el estado, React actualiza la interfaz. El renderizado condicional permite mostrar el catálogo, un indicador de carga, un error o un mensaje de resultados vacíos.

## 10. Uso de la API

Las consultas principales están centralizadas en `interfaceApi.js`. El inicio utiliza además `fetchRandomHomeCatalog`, definido en `movieService.js`.

La dirección base es:

```text
https://api.themoviedb.org/3
```

Las solicitudes utilizan `fetch`, `async/await` y respuestas JSON.

### Consultas utilizadas

| Endpoint | Información |
|---|---|
| `/movie/popular` | Películas populares. |
| `/tv/popular` | Series populares. |
| `/search/movie` | Búsqueda de películas. |
| `/search/tv` | Búsqueda de series. |
| `/movie/{id}` | Detalles de una película. |
| `/tv/{id}` | Detalles de una serie. |
| `/tv/{id}/season/{number}` | Episodios de una temporada. |

En los detalles se utiliza `append_to_response` para solicitar créditos, videos, recomendaciones y proveedores junto con la información principal.

Las peticiones configuran el idioma `es-MX`, aunque algunos textos pueden no estar disponibles en español.

### Normalización de datos

TMDb utiliza campos distintos para películas y series. La función `normalize` unifica los datos que necesita la interfaz:

- `title`: título de película o nombre de serie.
- `release_date`: fecha de estreno o primera emisión.
- `media_type`: `movie` o `tv`.

Esto permite reutilizar las mismas tarjetas para ambos tipos de contenido.

### Imágenes

Las imágenes se obtienen combinando una dirección base, un tamaño y la ruta devuelta por TMDb. El proyecto utiliza tamaños como `w500`, `w780` y `original`. [Documentación de imágenes](https://developer.themoviedb.org/docs/image-basics).

Cuando no existe una ruta de imagen se utiliza `placeholder.svg`.

### Carga y errores

`useResource` administra:

- Datos recibidos.
- Estado de carga.
- Mensajes de error.
- Reintentos.
- Cancelación de consultas mediante `AbortController`.

También evita que una respuesta de una consulta anterior actualice una pantalla que ya cambió.

## 11. Funcionamiento general

### Inicio

Consulta películas y series populares de páginas elegidas aleatoriamente entre las primeras cinco. Mezcla los resultados, reserva cinco títulos para el carrusel y utiliza el resto en las recomendaciones.

Con las respuestas habituales de veinte elementos por consulta, se obtienen cuarenta títulos: cinco destacados y treinta y cinco tarjetas.

### Búsqueda

El buscador espera **350 milisegundos después de dejar de escribir** antes de consultar la API. Enter y el botón “Buscar” ejecutan la búsqueda inmediatamente.

En Películas consulta películas; en Series consulta series; en Explorar consulta ambas. Al cambiar el término, reinicia la paginación y el filtro. Al borrar el texto, vuelve al catálogo popular.

### Filtros

Explorar permite filtrar por tipo. Películas y Series ofrecen filtros de género.

Los filtros se aplican a los resultados de la página cargada, no a todo el catálogo de TMDb.

### Detalles

Seleccionar una tarjeta abre una pantalla con título, sinopsis, año, calificación, géneros, duración o temporadas, créditos y recomendaciones.

También permite consultar disponibilidad en México y reproducir un tráiler de YouTube cuando existe un video adecuado.

### Colecciones

Se pueden agregar y retirar títulos de:

- Favoritos.
- Quiero ver.
- Ya vi.

Sin sesión, los cambios se guardan en `localStorage` con la clave `cinepollis.collection`. Con sesión, las listas y calificaciones se guardan en PostgreSQL mediante el backend y se recuperan al volver a entrar. Los datos locales anteriores no se importan automáticamente a la cuenta ni se sincronizan con una cuenta de TMDb.

## 12. Navegación y diseño adaptable

La navegación utiliza el fragmento de la URL y el evento `hashchange`, sin React Router.

Ejemplos:

```text
#/
#/explorar
#/peliculas
#/series
#/favoritos
#/quiero-ver
#/ya-vi
#/pelicula/157336
#/serie/70523
```

El diseño utiliza CSS Grid, Flexbox y consultas de medios. En pantallas pequeñas se muestra una navegación inferior y una sola columna de tarjetas.

Se incluyen etiquetas accesibles, navegación del carrusel mediante teclado, control de foco en modales y respeto por la preferencia de reducir movimiento.

## 13. Relación con los requisitos de la actividad

| Requisito | Implementación |
|---|---|
| Catálogo de al menos veinte títulos mediante un arreglo de objetos | Arreglos obtenidos de las consultas de películas y series; cuadrícula del inicio. |
| Tarjetas con imagen, título y género | Componente `Card`. |
| Búsqueda por título | `Search` y consultas de búsqueda de TMDb. |
| Filtros por género o tipo | Filtros del controlador `Catalog`. |
| Información detallada | `DetailScreen` y `SeasonScreen`. |
| Marcar y desmarcar favoritos | Función `toggle`. |
| Sección de favoritos | `CollectionScreen`. |
| Componentes, estado y eventos | Componentes funcionales, props y hooks de React. |
| Interfaz adaptable | Reglas responsive en CSS. |

## 14. Guía de pruebas y demostración

Antes de entregar, comprobar:

| Prueba | Resultado esperado |
|---|---|
| Abrir el inicio | Carrusel y catálogo con al menos veinte tarjetas cuando la API responde normalmente. |
| Escribir un título | Actualización de resultados después de la pausa de escritura. |
| Borrar la búsqueda | Regreso al catálogo popular. |
| Aplicar un filtro | Mostrar únicamente coincidencias dentro de los resultados cargados. |
| Seleccionar una tarjeta | Mostrar la información del título correcto. |
| Agregar un favorito | Aparecer en la sección Favoritos. |
| Recargar la página | Conservar los favoritos guardados. |
| Retirar un favorito | Desaparecer de la colección. |
| Cambiar de página | Cargar otro grupo de resultados. |
| Abrir un tráiler | Reproducirlo o informar que no está disponible. |
| Cambiar el ancho de la ventana | Adaptar tarjetas y navegación. |
| Ejecutar `npm run build` | Generar la compilación de producción. |

Esta tabla es una guía de comprobación manual. Las pruebas automatizadas del backend se ejecutan con `npm run test:server`; comprueban rutas, validaciones y sincronización con dobles de prueba, sin conectarse a bases de datos reales.

Para la demostración en clase se puede seguir el recorrido: inicio, búsqueda, filtros, detalles, favoritos y recarga para mostrar persistencia.

## 15. Despliegue y consideraciones

La compilación genera archivos estáticos en `dist/`. Para desplegar en Vercel se configura:

- Framework: Vite.
- Comando de compilación: `npm run build`.
- Directorio de salida: `dist`.
- Credencial de TMDb mediante las variables de entorno del despliegue.

El catálogo requiere conexión a internet y disponibilidad de TMDb. La reproducción de videos depende de YouTube.

La búsqueda escrita se conserva en el estado de la pantalla y no modifica automáticamente la URL. Los cambios de género filtran la página actual.

La aplicación es un explorador de información: no reproduce las películas o series completas.

## 16. Servidor y conexiones privadas

El servidor usa Node.js y Express 5, PostgreSQL en Supabase y MongoDB Atlas. Su configuración
local está en `.env.server.local`, excluido de Git. Consultar los formatos en
`.env.server.example` y completar `DATABASE_URL` y `MONGODB_URI`.
Las contraseñas con caracteres especiales deben codificarse para una URL.
El usuario de MongoDB debe tener acceso a `cinepollis_social`. Para Atlas,
la conexión utiliza `authSource=admin`.

Ejecutar `npm run dev:server` en una terminal y `npm run dev` en otra.
Vite dirige las solicitudes `/api` al servidor local del puerto 3001.
`GET /api/health` comprueba que el servidor responde.
`npm run check:db` comprueba las conexiones y la lectura de ambas bases sin
mostrar datos personales ni credenciales. La configuración de red de Atlas debe
permitir conectarse desde el equipo o servidor.

### Organización de Express

- `server/app.js` crea la aplicación y registra las rutas `/api/health`, `/api/activity`, `/api/auth/:action` y `/api/account/:action`, además de `/api/users/:action`.
- `server/index.js` inicia el servidor local y cierra sus conexiones al detenerlo.
- Las entradas de `api/` exportan la misma aplicación Express para las funciones de Vercel; no abren un puerto adicional.
- Los controladores conservan sus métodos HTTP, validación de sesión, cookies y lectura de JSON mediante `readBody`.
- Las rutas desconocidas responden con 404 y un objeto JSON en español. Los errores inesperados responden con 500 sin exponer detalles internos.
- `server/app.test.js` prueba las rutas en un puerto temporal, sin credenciales ni bases de datos.

Las conexiones se reutilizan y PostgreSQL verifica el certificado TLS.
Si requiere una CA específica, configurar `DATABASE_SSL_CA` con su certificado
PEM obtenido de Supabase.

En Vercel, configurar las variables privadas en el proyecto y desplegar los
cambios. La función `api/health.js` ofrece la misma ruta. El archivo local
de variables permanece en el equipo. Usar nombres sin prefijo `VITE_`
para las credenciales de bases de datos.

El registro y login están en `/api/auth/register` y `/api/auth/login`.
Las contraseñas se guardan con Argon2id y las sesiones con un digest SHA-256
del token de su cookie HttpOnly, SameSite=Strict y Secure en producción.
La sesión dura como máximo siete días. Las rutas `me`, `heartbeat` y `logout`
consultan, actualizan actividad y cierran la sesión.

Configurar `APP_ORIGIN` con el origen exacto de la página, por ejemplo
`https://explorador-peliculas-series.vercel.app`, sin barra final.
Para usar Turnstile registrar ese dominio con Cloudflare y configurar
`TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET_KEY` en el servidor.
La clave secreta se usa solo para validar los tokens con Cloudflare.
El formulario solicita un CAPTCHA en cada registro o intento de acceso.

Para pruebas locales se puede establecer `AUTH_TEST_CAPTCHA=true` en
`.env.server.local` y reiniciar el servidor. Este modo utiliza las claves
oficiales de prueba de Cloudflare y solo funciona fuera de Vercel y producción.
Sin claves reales configuradas, el servidor publicado rechaza registro y login.

Cinco contraseñas incorrectas bloquean la cuenta durante 15 minutos.
Si existe una sesión vigente con actividad en los últimos cinco minutos,
se rechaza el nuevo login. Una sesión inactiva se reemplaza, invalidando
su token anterior. La página confirma actividad una vez por minuto cuando
está visible y se usó recientemente. Consultar la sesión no renueva actividad.

La cuenta existente `admin@cinepollis.com` tiene la opción **Administración**
en el header para abrir `#/administracion`. El servidor valida la sesión y el
correo; el registro público reserva esa dirección para impedir su suplantación.
El panel permite crear un dump PostgreSQL con una razón obligatoria de hasta
500 caracteres. La fecha, el administrador, la razón, el tamaño, el checksum y
el alcance parcial se guardan en la tabla privada
`cinepollis_backup_control.admin_backups` del proyecto destino.

Para habilitar backups hay que instalar `pg_dump` y `pg_restore` en el servidor
local. No se requiere aplicar una migración en el origen: el servidor crea el
esquema de auditoría privado en el proyecto destino. `BACKUP_DATABASE_URL` es
opcional: si se configura con una cuenta privilegiada para la misma base que
`DATABASE_URL`, se intenta un dump completo del esquema de aplicación
`cinepollis`. El proceso no incluye esquemas internos de Supabase como `auth`
o `storage`. Si `BACKUP_DATABASE_URL` se deja vacío, usa `DATABASE_URL`, copia
solo las filas visibles según sus permisos/RLS y omite los datos de tablas sin
permiso de lectura. El panel informa que ese backup es parcial; las políticas
RLS aún pueden ocultar filas de tablas incluidas.

Configurar también `BACKUP_DESTINATION_DATABASE_URL` con la conexión del
proyecto Supabase destino (base `postgres`), que debe ser distinto del origen.
En cada operación, `pg_restore` reemplaza transaccionalmente los objetos
incluidos en el dump; la base destino debe estar vacía antes del primer uso.
Los roles globales y privilegios no se copian.
Si las políticas RLS del origen mencionan roles que no existen en el destino,
el worker crea roles homónimos `NOLOGIN` para restaurar las políticas, sin copiar
contraseñas, membresías ni privilegios.

El archivo `.dump` se guarda además en el bucket privado `cinepollis-backups`
del proyecto indicado por `SUPABASE_URL`; configurar allí también
`SUPABASE_SERVICE_ROLE_KEY` en `.env.server.local`, nunca usar `VITE_` para
esta clave. El primer backup crea el bucket si todavía no existe. Las
credenciales PostgreSQL deben mantenerse privadas y los caracteres reservados
de la contraseña deben codificarse para URL. La generación funciona en el
servidor local; en Vercel se requiere desplegar un worker con `pg_dump` y
`pg_restore` antes de habilitarla en producción.
El panel permite revisar el historial de backups con razón, administrador y
fecha/hora registrados en la base destino.

Para previsualizar esta pantalla sin base de datos en desarrollo, iniciar Vite
y abrir `http://localhost:5173/?admin-preview=1#/`. Este modo solo está
disponible durante el desarrollo local y no habilita operaciones de backup.

Los correos aún no se verifican y la recuperación de contraseña está pendiente.
La búsqueda de personas, los perfiles y sus relaciones usan cuentas registradas en PostgreSQL. Los planes compartidos del prototipo siguen siendo locales y su backend está pendiente. La página Actividad utiliza las calificaciones públicas reales.

### Listas y calificaciones personales

Aplicar las migraciones de `database/postgresql` en orden, incluidas
`009_presentacion_titulos.sql`, `010_privacidad_social.sql` y
`011_calificaciones_temporada.sql`. Configurar `TMDB_API_KEY` (o `TMDB_READ_TOKEN`)
en el servidor para verificar los títulos contra TMDb.

Con sesión iniciada, Favoritos, Quiero ver, Ya vi y las calificaciones se
guardan en Supabase y se recuperan al volver a entrar. Mi cuenta muestra las
calificaciones de películas, temporadas y episodios. Una nota implica que el
título ya fue visto. Calificar una temporada no genera notas ni registros de
vista para todos sus episodios.
Eliminar una nota conserva el estado de visto y las demás listas.
En Mi cuenta, Calificadas muestra únicamente notas vigentes (incluido cero).
Al eliminar una nota, el título sale de Calificadas y permanece en Vistas;
Favoritos y Quiero ver conservan sus propios filtros.
Calificadas, Vistas, Quiero ver y Favoritos muestran hasta tres tarjetas por
vista. Si hay más, las flechas permiten recorrerlas y el contador indica
la vista actual y el total. Cada cambio de pestaña vuelve a su primera vista.
Los promedios de temporadas siguen utilizando todas las notas, incluidas
las que están en otras vistas.

En el detalle de una serie se puede elegir **Temporada completa** o **Por
episodio**. La valoración general de una temporada se guarda por separado:
se usa mientras no existan episodios calificados en esa temporada. Cuando se
califica algún episodio, el promedio usa exclusivamente los episodios con nota.
Editar o eliminar notas recalcula el promedio; al retirar todas las notas de
episodios, vuelve a utilizarse la valoración general, si existe. Cero es una
nota válida; los episodios sin nota no cuentan. La escala admite pasos de
media estrella entre 0 y 5 y los promedios se muestran con dos decimales.

Por ejemplo, una valoración general de 3.5 da un promedio de 3.5. Al calificar
dos episodios con 5 y 3, el promedio pasa a 4. La valoración general no se
cuenta como un tercer episodio. El promedio de la serie conserva el peso de
cada episodio calificado y usa la nota general de aquellas temporadas que
todavía no tienen episodios calificados. Las estadísticas personales aplican
la misma exclusión para no duplicar las notas generales.

Para una base que ya tiene 010, el propietario de las tablas y vistas debe
ejecutar únicamente 011 una vez. La migración conserva las entradas existentes,
admite títulos de tipo season y actualiza las vistas season_scores,
series_scores y profile_stats. Hasta aplicarla, la interfaz mantiene disponible
la calificación por episodio y deshabilita la opción de temporada completa.

`GET /api/account/entries` consulta los registros de la sesión.
`POST /api/account/list` asigna un estado a una lista y
`POST /api/account/rating` crea, actualiza o elimina una calificación.
El servidor verifica la sesión y obtiene la identidad del usuario de su cookie;
el identificador del cuerpo solo sirve para detectar cambios de cuenta.
Las escrituras son transaccionales y usan títulos verificados con TMDb.
Para una temporada, title contiene kind: "season", su id de TMDb, seriesId y
season. Para un episodio se utiliza kind: "episode" y también episode.
El backend comprueba esos identificadores contra TMDb; el cliente no decide
el nombre ni los metadatos que se guardan.

Las respuestas de cuenta incluyen seasonScores y seriesScores. Cada resumen
de temporada informa score (promedio efectivo), generalScore (nota general),
ratedEpisodes y source ("season" o "episodes"). profile.season_ratings_enabled
indica si está instalada la migración 011. Los perfiles públicos incluyen
estos resúmenes solo cuando el historial es público o lo consulta el dueño.

Sin sesión, las listas siguen guardándose en el navegador. Estos datos previos
no se importan automáticamente a una cuenta. Las calificaciones requieren
iniciar sesión.

### Actividad pública en MongoDB

`GET /api/activity` devuelve hasta 20 calificaciones públicas con paginación
por cursor. Incluye películas, temporadas y episodios; las críticas con spoilers requieren
pulsar Mostrar crítica. Nunca devuelve correos, contraseñas o tokens.

El servidor transfiere `activity_outbox` de Supabase a la colección `activity`
de MongoDB después de guardar y antes de consultar la comunidad. Procesa hasta
50 eventos por solicitud, con bloqueo entre procesos, versiones bigint y
actualizaciones idempotentes. Solo marca el evento como procesado después de
confirmar MongoDB. Si falla, conserva el evento y reintenta en la siguiente
consulta o escritura; el guardado personal sigue siendo válido.

Se utiliza la validación e índices de `database/mongodb/001_atlas.js`.
Las notas eliminadas se ocultan mediante documentos sin crítica ni actor.
Cada lectura verifica además en Supabase que la nota y el historial sigan
siendo públicos y actuales. Favoritos y Quiero ver no generan publicaciones.
Editar una nota conserva su fecha original y no crea publicaciones duplicadas.
Una publicación de temporada muestra la valoración general guardada; el promedio
efectivo se consulta en el detalle y en los resúmenes de la API.
El botón Actualizar vuelve a consultar la comunidad; no hay proceso programado
independiente ni actualización automática en tiempo real.

## 17. Créditos

Los datos e imágenes del catálogo proceden de The Movie Database.

Este producto utiliza la API de TMDb, pero TMDb no lo respalda ni certifica.

## Funciones sociales

Para actualizar una base hasta 009, ejecutar primero `database/postgresql/010_privacidad_social.sql` y después `database/postgresql/011_calificaciones_temporada.sql`. Si ya tiene 010, ejecutar solo 011. Para una instalación nueva, usar `database/postgresql/instalar.sql` desde psql. La configuración del servidor se explica en este README.

Actividad permite buscar cuentas registradas por nombre o @usuario. Cada resultado abre su perfil; seguir/dejar de seguir persiste en PostgreSQL. Mi cuenta permite ocultar el historial; el servidor omite títulos, notas, críticas y estadísticas a otros visitantes. Las listas de favoritos y pendientes siempre son personales.

La búsqueda espera 300 ms y cancela solicitudes obsoletas. Muestra hasta 20 resultados; seguidores y seguidos tienen páginas de 20 cuentas.

`npm run test:acceptance` usa TEST_DATABASE_URL de .env.acceptance.local y una base local exclusiva. Las cuentas y PostgreSQL son reales; los servicios externos se simulan. Sin esa variable el test se omite.

La compra simulada y el historial de compras siguen pendientes para completar todos los requisitos de la profesora.

Rutas sociales principales:

| Método y ruta | Función |
|---|---|
| GET /api/users/search?q=texto | Buscar cuentas por nombre o @usuario. |
| GET /api/users/profile?username=usuario | Leer un perfil respetando su privacidad. |
| GET /api/users/followers?username=usuario | Listar seguidores con paginación. |
| GET /api/users/following?username=usuario | Listar seguidos con paginación. |
| POST /api/users/follow | Seguir o dejar de seguir desde la sesión actual. |
| POST /api/account/privacy | Cambiar la privacidad del historial propio. |
