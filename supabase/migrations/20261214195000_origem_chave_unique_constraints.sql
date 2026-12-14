BEGIN;

-- Índices parciais não são inferidos pelo ON CONFLICT (origem_chave).
-- As constraints completas mantêm múltiplos NULL permitidos e garantem a
-- unicidade de toda origem_chave preenchida nas duas tabelas de publicação.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ofertas_origem_chave_key'
      AND conrelid = 'afiliados.ofertas'::regclass
  ) THEN
    ALTER TABLE afiliados.ofertas
      ADD CONSTRAINT ofertas_origem_chave_key UNIQUE (origem_chave);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ofertas_curadas_origem_chave_key'
      AND conrelid = 'afiliados.ofertas_curadas'::regclass
  ) THEN
    ALTER TABLE afiliados.ofertas_curadas
      ADD CONSTRAINT ofertas_curadas_origem_chave_key UNIQUE (origem_chave);
  END IF;
END
$$;

DROP INDEX IF EXISTS afiliados.ofertas_origem_chave_uidx;
DROP INDEX IF EXISTS afiliados.ofertas_curadas_origem_chave_uidx;

COMMIT;
