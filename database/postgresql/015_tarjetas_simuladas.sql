-- Tarjetas de PRUEBA por usuario. Aplicar una vez después de 014.
-- Conserva compras y usuarios existentes. No almacena PAN completo ni CVV.
BEGIN;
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
