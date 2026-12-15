-- Lista de anunciantes Lomadee autorizados a alimentar a fila do Telegram.
BEGIN;
CREATE TABLE IF NOT EXISTS afiliados.anunciantes_lomadee (
  organization_id text PRIMARY KEY,
  nome text NOT NULL CHECK (length(btrim(nome)) > 0),
  dominio text NOT NULL CHECK (length(btrim(dominio)) > 0),
  ativo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE afiliados.anunciantes_lomadee ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE afiliados.anunciantes_lomadee FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE afiliados.anunciantes_lomadee TO authenticated, service_role;
DROP POLICY IF EXISTS admin_read_anunciantes_lomadee ON afiliados.anunciantes_lomadee;
CREATE POLICY admin_read_anunciantes_lomadee ON afiliados.anunciantes_lomadee
  FOR SELECT TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');
DROP POLICY IF EXISTS admin_insert_anunciantes_lomadee ON afiliados.anunciantes_lomadee;
CREATE POLICY admin_insert_anunciantes_lomadee ON afiliados.anunciantes_lomadee
  FOR INSERT TO authenticated
  WITH CHECK (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');
DROP POLICY IF EXISTS admin_update_anunciantes_lomadee ON afiliados.anunciantes_lomadee;
CREATE POLICY admin_update_anunciantes_lomadee ON afiliados.anunciantes_lomadee
  FOR UPDATE TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com')
  WITH CHECK (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');
COMMIT;
NOTIFY pgrst, 'reload config';
