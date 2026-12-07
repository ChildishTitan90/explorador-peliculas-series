-- Propuesta de migracion LOCAL, despues de 012_calificaciones_serie.sql.
-- Se entrega aparte para conservar el historial de migraciones del proyecto.
-- Ya esta incluida en 01_esquema_completo_local.sql: NO ejecutar ambos.
-- Alcance: compra individual de peliculas digitales, una unidad por titulo.
-- Moneda: MXN. Precios de demostracion, sin cobros ni datos de tarjetas.
-- La API futura debe tomar user_id de la sesion, nunca del cliente.
BEGIN;
SET LOCAL search_path = cinepollis, public;

DO $local_guard$
BEGIN
  IF current_database() <> 'cinepollis' AND current_database() !~ '^cinepollis_test_[a-z0-9_]+$' THEN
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
COMMIT;
