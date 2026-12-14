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

CREATE UNIQUE INDEX IF NOT EXISTS ofertas_fila_origem_chave_uidx
  ON afiliados.ofertas_fila (origem_chave)
  WHERE origem_chave IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ofertas_curadas_origem_chave_uidx
  ON afiliados.ofertas_curadas (origem_chave)
  WHERE origem_chave IS NOT NULL;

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
