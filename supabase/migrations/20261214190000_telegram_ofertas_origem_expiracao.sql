-- Campos de identidade e validade para ofertas recebidas pelo Telegram.
BEGIN;

ALTER TABLE IF EXISTS afiliados.ofertas_fila
  ADD COLUMN IF NOT EXISTS origem_chave text,
  ADD COLUMN IF NOT EXISTS expira_em timestamptz,
  ADD COLUMN IF NOT EXISTS badge text,
  ADD COLUMN IF NOT EXISTS codigos_produto text[];

ALTER TABLE IF EXISTS afiliados.ofertas_curadas
  ADD COLUMN IF NOT EXISTS origem_chave text,
  ADD COLUMN IF NOT EXISTS expira_em timestamptz,
  ADD COLUMN IF NOT EXISTS badge text,
  ADD COLUMN IF NOT EXISTS codigos_produto text[];

ALTER TABLE IF EXISTS afiliados.ofertas
  ADD COLUMN IF NOT EXISTS badge text,
  ADD COLUMN IF NOT EXISTS codigos_produto text[];

-- A imagem local da capa de vitrine é um tipo válido, sem upload externo.
ALTER TABLE IF EXISTS afiliados.ofertas_fila
  DROP CONSTRAINT IF EXISTS ofertas_fila_imagem_origem_check;
ALTER TABLE IF EXISTS afiliados.ofertas_fila
  ADD CONSTRAINT ofertas_fila_imagem_origem_check
  CHECK (imagem_origem = ANY (ARRAY[
    'upload_admin', 'link_colado', 'pagina_oferta', 'logo_anunciante',
    'logo_deab', 'nenhuma', 'capa_vitrine'
  ]));

ALTER TABLE IF EXISTS afiliados.ofertas_curadas
  DROP CONSTRAINT IF EXISTS ofertas_curadas_imagem_tipo_check;
ALTER TABLE IF EXISTS afiliados.ofertas_curadas
  ADD CONSTRAINT ofertas_curadas_imagem_tipo_check
  CHECK (imagem_tipo = ANY (ARRAY[
    'manual_upload', 'manual_url', 'promocao', 'logo_anunciante',
    'logo_deab', 'capa_vitrine'
  ]));

CREATE UNIQUE INDEX IF NOT EXISTS ofertas_fila_origem_chave_uidx
  ON afiliados.ofertas_fila (origem_chave)
  WHERE origem_chave IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ofertas_curadas_origem_chave_uidx
  ON afiliados.ofertas_curadas (origem_chave)
  WHERE origem_chave IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ofertas_origem_chave_uidx
  ON afiliados.ofertas (origem_chave)
  WHERE origem_chave IS NOT NULL;

-- A conta administradora pode publicar/renovar ofertas; visitantes continuam
-- limitados à leitura de ofertas ativas pela política pública já existente.
GRANT INSERT, UPDATE ON TABLE afiliados.ofertas TO authenticated;

DROP POLICY IF EXISTS admin_insert_ofertas ON afiliados.ofertas;
CREATE POLICY admin_insert_ofertas
  ON afiliados.ofertas
  FOR INSERT TO authenticated
  WITH CHECK (
    lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com'
  );

DROP POLICY IF EXISTS admin_update_ofertas ON afiliados.ofertas;
CREATE POLICY admin_update_ofertas
  ON afiliados.ofertas
  FOR UPDATE TO authenticated
  USING (
    lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com'
  )
  WITH CHECK (
    lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com'
  );

-- A API pública v2 lê afiliados.ofertas. Só altera se for tabela física,
-- evitando falha caso o objeto seja uma view.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'afiliados' AND c.relname = 'ofertas'
      AND c.relkind IN ('r', 'p')
  ) THEN
    EXECUTE 'ALTER TABLE afiliados.ofertas ADD COLUMN IF NOT EXISTS expira_em timestamptz';
    EXECUTE 'ALTER TABLE afiliados.ofertas ADD COLUMN IF NOT EXISTS origem_chave text';
    EXECUTE 'ALTER TABLE afiliados.ofertas ADD COLUMN IF NOT EXISTS badge text';
  END IF;
END $$;

COMMIT;
