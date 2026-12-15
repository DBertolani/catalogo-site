BEGIN;

ALTER TABLE afiliados.anunciantes_awin
  ADD COLUMN IF NOT EXISTS modo_nicho text NOT NULL DEFAULT 'filtrar_nicho'
  CHECK (modo_nicho IN ('importar_tudo', 'filtrar_nicho'));

ALTER TABLE afiliados.anunciantes_lomadee
  ADD COLUMN IF NOT EXISTS modo_nicho text NOT NULL DEFAULT 'filtrar_nicho'
  CHECK (modo_nicho IN ('importar_tudo', 'filtrar_nicho'));

COMMENT ON COLUMN afiliados.anunciantes_awin.modo_nicho IS
  'Importar tudo da loja ou aplicar o filtro global de nicho.';
COMMENT ON COLUMN afiliados.anunciantes_lomadee.modo_nicho IS
  'Importar tudo da loja ou aplicar o filtro global de nicho.';

COMMIT;
NOTIFY pgrst, 'reload config';
