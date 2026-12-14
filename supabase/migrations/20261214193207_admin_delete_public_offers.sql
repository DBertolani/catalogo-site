BEGIN;

GRANT UPDATE, DELETE ON TABLE afiliados.ofertas TO authenticated, service_role;
GRANT UPDATE, DELETE ON TABLE afiliados.ofertas_curadas TO authenticated, service_role;

DROP POLICY IF EXISTS admin_delete_ofertas ON afiliados.ofertas;
CREATE POLICY admin_delete_ofertas
  ON afiliados.ofertas
  FOR DELETE
  TO authenticated
  USING (
    lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com'
  );

NOTIFY pgrst, 'reload config';

COMMIT;
