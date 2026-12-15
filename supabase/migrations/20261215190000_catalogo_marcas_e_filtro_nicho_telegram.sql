ALTER TABLE afiliados.ofertas ADD COLUMN IF NOT EXISTS marca text;
ALTER TABLE afiliados.ofertas_curadas ADD COLUMN IF NOT EXISTS marca text;
ALTER TABLE afiliados.ofertas_fila ADD COLUMN IF NOT EXISTS marca text;

UPDATE afiliados.ofertas SET marca = CASE
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Xiaomi%' THEN 'Xiaomi'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Samsung%' THEN 'Samsung'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Motorola%' THEN 'Motorola'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Apple%' OR concat_ws(' ', titulo, anunciante) ILIKE '%iPhone%' THEN 'Apple'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Electrolux%' THEN 'Electrolux'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Brastemp%' THEN 'Brastemp'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Consul%' THEN 'Consul'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Tramontina%' THEN 'Tramontina'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Nintendo%' THEN 'Nintendo'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Acer%' THEN 'Acer'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Lenovo%' THEN 'Lenovo'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Malwee%' THEN 'Malwee'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Elgin%' THEN 'Elgin'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Stanley%' THEN 'Stanley'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%KaBuM%' THEN 'KaBuM!'
  ELSE marca END
WHERE marca IS NULL OR btrim(marca) = '';

UPDATE afiliados.ofertas_curadas SET marca = CASE
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Xiaomi%' THEN 'Xiaomi'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Samsung%' THEN 'Samsung'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Motorola%' THEN 'Motorola'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Apple%' OR concat_ws(' ', titulo, anunciante) ILIKE '%iPhone%' THEN 'Apple'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Electrolux%' THEN 'Electrolux'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Brastemp%' THEN 'Brastemp'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Consul%' THEN 'Consul'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Tramontina%' THEN 'Tramontina'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Nintendo%' THEN 'Nintendo'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Acer%' THEN 'Acer'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Lenovo%' THEN 'Lenovo'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Malwee%' THEN 'Malwee'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Elgin%' THEN 'Elgin'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Stanley%' THEN 'Stanley'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%KaBuM%' THEN 'KaBuM!'
  ELSE marca END
WHERE marca IS NULL OR btrim(marca) = '';

UPDATE afiliados.ofertas_fila SET marca = CASE
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Xiaomi%' THEN 'Xiaomi'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Samsung%' THEN 'Samsung'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Motorola%' THEN 'Motorola'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Apple%' OR concat_ws(' ', titulo, anunciante) ILIKE '%iPhone%' THEN 'Apple'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Electrolux%' THEN 'Electrolux'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Brastemp%' THEN 'Brastemp'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Consul%' THEN 'Consul'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Tramontina%' THEN 'Tramontina'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Nintendo%' THEN 'Nintendo'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Acer%' THEN 'Acer'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Lenovo%' THEN 'Lenovo'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Malwee%' THEN 'Malwee'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Elgin%' THEN 'Elgin'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%Stanley%' THEN 'Stanley'
  WHEN concat_ws(' ', titulo, anunciante) ILIKE '%KaBuM%' THEN 'KaBuM!'
  ELSE marca END
WHERE marca IS NULL OR btrim(marca) = '';

CREATE TABLE IF NOT EXISTS afiliados.config_filtro_telegram (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ativo boolean NOT NULL DEFAULT true,
  palavras_permitidas text[] NOT NULL DEFAULT ARRAY[
    'smartphone','celular','xiaomi','poco','redmi','samsung','galaxy','motorola',
    'iphone','notebook','tablet','tv','smart tv','monitor','fone','smartwatch',
    'air fryer','geladeira','ar condicionado','lavadora','eletrodomestico'
  ]::text[],
  palavras_bloqueadas text[] NOT NULL DEFAULT ARRAY[]::text[],
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO afiliados.config_filtro_telegram (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE afiliados.config_filtro_telegram ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON afiliados.config_filtro_telegram FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON afiliados.config_filtro_telegram TO service_role;
