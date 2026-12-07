# Backend local: PostgreSQL y compras simuladas

Esta rama usa exclusivamente PostgreSQL local. La base es cinepollis y el esquema también se llama cinepollis. El backend rechaza hosts remotos, otras bases y el arranque en producción. Las bases cinepollis_test_* se reservan a pruebas.

## Configuración y arranque

Copia .env.server.example a .env.server.compras.local y completa la contraseña local y la clave de TMDb. El archivo .local está excluido de Git. Las contraseñas con caracteres reservados deben codificarse para URL.

```dotenv
DATABASE_URL=postgresql://postgres:CONTRASENA_LOCAL@127.0.0.1:5432/cinepollis
DATABASE_SSL_MODE=disable
SERVER_PORT=3001
APP_ORIGIN=http://localhost:5173
AUTH_TEST_CAPTCHA=true
TMDB_API_KEY=CLAVE_TMDB
```

```powershell
npm run check:db
npm run dev:server:compras
# En otra terminal:
npm run dev
```

dev:server también usa .env.server.compras.local. No se carga .env.server.local. No se requiere MongoDB ni MONGODB_URI. AUTH_TEST_CAPTCHA usa las claves oficiales de prueba y aún consulta la verificación de Cloudflare; TMDb y CAPTCHA requieren internet.

## Esquema

Si ya ejecutaste el SQL completo local entregado, no repitas la instalación ni las migraciones 013/014.

Para una instalación nueva con pgAdmin: crea una base cinepollis local vacía y ejecuta postgresql/instalar_local_pgadmin.sql completo desde Query Tool sobre esa base. Si una ejecución anterior dejó una transacción abortada, ejecuta ROLLBACK por separado antes de reintentar.

Con psql, postgresql/instalar.sql incluye el esquema anterior y las migraciones 013 y 014. En instalaciones antiguas que ya tienen 012, aplicar 013 y después 014 una sola vez. No se importan datos ni cuentas del proyecto compartido.

013 crea products, carts, cart_items, purchases, purchase_items y simulate_checkout. 014 crea public_activity y desactiva los triggers de la antigua cola de proyección. La tabla activity_outbox se conserva por compatibilidad, sin nuevas escrituras automáticas. No se necesita procesarla.

## Rutas de compras

Todas las respuestas usan JSON y Cache-Control: no-store. Excepto la cotización pública, se requiere la cookie de sesión existente. Los POST requieren Origin autorizado y Content-Type: application/json. El servidor obtiene el usuario de la sesión; userId es opcional y, si se envía, debe coincidir con ella.

| Método | Ruta | Entrada | Respuesta |
| --- | --- | --- | --- |
| GET | /api/shop/product?tmdbId=603 | ID de TMDb | unitPrice, currency, available, simulated |
| GET | /api/shop/cart | Cookie | items, itemCount, totalAmount, canCheckout |
| POST | /api/shop/cart | {"title":{"kind":"movie","id":603}} | Carrito actualizado |
| POST | /api/shop/remove | {"tmdbId":603} | Carrito actualizado |
| POST | /api/shop/clear | {} | Carrito vacío |
| POST | /api/shop/checkout | {"idempotencyKey":"UUID","cardId":"UUID"} | {"purchase":{...}} |
| GET | /api/shop/purchases?cursor=... | Cursor opcional | purchases y nextCursor |
| GET | /api/shop/purchase?id=UUID | ID de compra propia | {"purchase":{...}} |

La compra es individual y digital: una unidad por película, máximo 50 títulos por carrito. Agregar repetidamente el mismo título no lo duplica. No se permite volver a comprar una película propia. Las series, membresías y pagos reales quedan fuera de este flujo.

La confirmación crea la compra y sus líneas, conserva nombre/precio histórico y vacía el carrito en una transacción. Generar la clave con crypto.randomUUID() y reutilizarla solo para reintentar la MISMA compra. Una repetición devuelve la compra existente sin consumir otro carrito. Para otra compra, generar una clave nueva.

No enviar importes ni datos de tarjeta. Los precios que envíe el cliente no se utilizan. Los importes se leen desde products y la función SQL calcula el total. Cada cambio del carrito serializa por cuenta y valida de nuevo la sesión.

Las compras ajenas no aparecen en el historial y su consulta por ID devuelve 404. Los errores de validación usan 400, falta de sesión 401, origen 403, título/compra inexistente 404 y conflictos de disponibilidad/compra 409.

## Precios de demostración

Son precios ficticios de compra digital en MXN, distribuidos de forma estable por ID de TMDb y antigüedad:

| Antigüedad | Precios posibles |
| --- | --- |
| Hasta 180 días | $249, $279, $299, $329 |
| Hasta 2 años | $149, $169, $199, $229 |
| Hasta 10 años | $99, $129, $149, $169 |
| Más antiguas | $79, $99, $129, $149, $169 |
| Sin fecha disponible | $99, $129, $149 |

La escala toma como referencia el mercado de compra digital mexicano, sin reproducir una tarifa oficial: [Interestelar en JustWatch México](https://www.justwatch.com/mx/pelicula/interstellar) mostraba compra por $169 MXN al revisar el 6 de diciembre de 2026. Los precios de Cinepollis son simulados y no se sincronizan con proveedores.

El importe se guarda cuando se agrega por primera vez la película a un carrito y después prevalece el valor de products. No se cambian precios existentes al volver a agregarla. Las películas con fecha futura no se venden. El catálogo de TMDb se conserva y no se descarga completo a PostgreSQL.

## Calificaciones y Actividad

Registro, login, listas, notas de 0 a 5, críticas y spoilers conservan su contrato actual. /api/activity consulta public_activity directamente en PostgreSQL: ediciones, borrados y privacidad se reflejan al leer, sin sincronización externa. El cursor conserva los microsegundos de la fecha para no saltar entradas.

Los documentos anteriores sobre Atlas describen la versión compartida previa; para esta rama rige esta guía.

## Verificación

- npm run test:server ejecuta pruebas unitarias y omite la aceptación sin TEST_DATABASE_URL.
- npm run test:local crea una base cinepollis_test_compras_* temporal, instala las migraciones, prueba HTTP y PostgreSQL reales y elimina exclusivamente esa base al terminar. Requiere CREATEDB para el usuario local. Solo TMDb y CAPTCHA se simulan.
- npm run lint y npm run build verifican el proyecto.

Las pruebas cubren sesión, origen, carrito persistente, precios del servidor, películas inactivas, confirmaciones concurrentes, reintentos, historial privado, precios históricos y Actividad sin MongoDB.

## Flujo en la página

- La ficha de cada película muestra su precio y permite agregarla al carrito. Si falta sesión, el acceso regresa a la ficha al iniciar sesión.
- El icono del carrito en la cabecera muestra la cantidad de películas. La página #/carrito permite quitar títulos, revisar el total y confirmar la compra simulada sin datos bancarios.
- Después de confirmar se abre #/compra/ID con el comprobante persistente. #/compras y el enlace Mis compras de la cuenta muestran el historial con paginación.
- Las películas ya compradas muestran ese estado en su ficha. Las series no ofrecen compra individual.
- Si una confirmación pierde la conexión, se conserva su clave por cuenta en sessionStorage para comprobar/reintentar la misma compra, incluso después de recargar. El carrito permanece en PostgreSQL.
- Los estados vacíos, carga, errores y sesión ausente incluyen una acción para continuar. El diálogo de confirmación usa foco nativo y admite Escape cuando no está confirmando.


## Cartera y tarjeta de prueba animada

La ruta #/tarjetas permite guardar varias tarjetas ficticias por cuenta, quitarlas y volver al carrito. El editor actualiza la tarjeta mientras se escribe y gira al reverso al enfocar el CVV. Con movimiento reducido cambia de cara sin rotación espacial. La cartera y el formulario conservan el diseño oscuro existente.

El formulario requiere captura manual; los datos ficticios se entregan por separado. Los números públicos Visa/Mastercard provienen de [la documentación de pruebas de Stripe](https://docs.stripe.com/testing#cards). No hay integración con Stripe ni otro procesador. El formulario solo acepta los cuatro números de demostración incluidos. El PAN completo y el CVV se usan únicamente en el estado local del editor: no se envían en solicitudes ni se guardan en PostgreSQL, localStorage o sessionStorage.

El servidor recibe demoCardCode, holderName, expiryMonth, expiryYear y label. Valida el tipo ficticio, vencimiento, longitud e identidad de sesión; rechaza campos adicionales como number o cvv. PostgreSQL guarda solo metadatos y una marca de borrado. Las compras guardan referencia de tarjeta y una instantánea limitada a marca, últimos cuatro dígitos y alias. Quitar una tarjeta no altera comprobantes anteriores.

| Método | Ruta | Entrada |
| --- | --- | --- |
| GET | /api/shop/cards | Cookie de sesión |
| POST | /api/shop/cards | demoCardCode, holderName, expiryMonth, expiryYear, label |
| POST | /api/shop/remove-card | cardId |
| POST | /api/shop/update-card | cardId, holderName, expiryMonth, expiryYear, label |
| POST | /api/shop/checkout | idempotencyKey, cardId |

Las compras nuevas requieren tarjeta propia, vigente y no retirada. Los reintentos conservan la misma clave y tarjeta; una compra ya confirmada se puede recuperar aunque la tarjeta se haya retirado. Una FK compuesta impide referenciar una tarjeta de otra cuenta.

Si la base local ya existía, ejecutar npm run migrate:cards una vez. Aplica únicamente 015_tarjetas_simuladas.sql sobre cinepollis local y conserva todos los datos. El instalador para bases nuevas y el ejecutor de pruebas ya incluyen 015.

## Tarjetero para varias tarjetas

Desde tres tarjetas, la cartera y el selector de pago usan un tarjetero apilado con hasta cuatro capas visibles. Tocar un borde trae esa tarjeta al frente. Los controles anterior/siguiente recorren todas las tarjetas, incluidas las que no caben en la pila. En el pago la tarjeta al frente queda seleccionada, siempre que esté vigente. En la cartera se pueden consultar también las vencidas y quitar la tarjeta activa.

Las flechas del teclado y Home/End permiten recorrer el tarjetero. El movimiento normal desplaza las capas durante 380 ms y la preferencia de movimiento reducido cambia la selección sin ese desplazamiento. Una o dos tarjetas conservan la presentación anterior. No hay cambios en las tablas ni en la lógica del pago.

## Editar tarjetas

El botón Editar está disponible junto a cada tarjeta cuando hay una o dos, y debajo de la tarjeta activa en el tarjetero. Abre el formulario con el nombre, alias y vencimiento actuales. Guardar cambios actualiza la misma tarjeta y conserva su selección; Cancelar descarta la edición. El número se muestra enmascarado y es de solo lectura; para otro número se registra una tarjeta nueva. No se solicita CVV para editar los metadatos.

POST /api/shop/update-card valida sesión, origen, propietario, campos permitidos y fecha vigente. No permite editar tarjetas retiradas, cambiar marca o número ni agregar PAN/CVV al cuerpo. Los comprobantes anteriores conservan su instantánea original. Se utiliza la tabla existente; no se requiere ejecutar SQL adicional.
