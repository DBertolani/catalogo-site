BEGIN;
ALTER TABLE afiliados.anunciantes_lomadee
  DROP CONSTRAINT IF EXISTS anunciantes_lomadee_dominio_check;
ALTER TABLE afiliados.anunciantes_lomadee
  ALTER COLUMN dominio DROP NOT NULL;
COMMIT;
NOTIFY pgrst, 'reload config';
