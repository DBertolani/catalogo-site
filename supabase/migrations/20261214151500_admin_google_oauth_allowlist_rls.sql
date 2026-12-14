-- Restringe o painel de ofertas ao administrador autenticado via Google OAuth.
-- A autorização usa o e-mail assinado no JWT do Supabase Auth, nunca user_metadata.

BEGIN;

-- Remove as políticas ALL anteriores que liberavam escrita a qualquer autenticado.
DROP POLICY IF EXISTS auth_all_ofertas_fila ON afiliados.ofertas_fila;
DROP POLICY IF EXISTS auth_all_ofertas_curadas ON afiliados.ofertas_curadas;
DROP POLICY IF EXISTS auth_all_config_redes ON afiliados.config_redes;

-- SELECT administrativo completo; as políticas públicas SELECT já existentes
-- (config_redes ativas e ofertas_curadas ativas) são mantidas sem alteração.
DROP POLICY IF EXISTS admin_read_ofertas_fila ON afiliados.ofertas_fila;
CREATE POLICY admin_read_ofertas_fila ON afiliados.ofertas_fila
  FOR SELECT TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

DROP POLICY IF EXISTS admin_read_ofertas_curadas ON afiliados.ofertas_curadas;
CREATE POLICY admin_read_ofertas_curadas ON afiliados.ofertas_curadas
  FOR SELECT TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

DROP POLICY IF EXISTS admin_read_config_redes ON afiliados.config_redes;
CREATE POLICY admin_read_config_redes ON afiliados.config_redes
  FOR SELECT TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

-- ofertas_fila
DROP POLICY IF EXISTS admin_insert_ofertas_fila ON afiliados.ofertas_fila;
CREATE POLICY admin_insert_ofertas_fila ON afiliados.ofertas_fila
  FOR INSERT TO authenticated
  WITH CHECK (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

DROP POLICY IF EXISTS admin_update_ofertas_fila ON afiliados.ofertas_fila;
CREATE POLICY admin_update_ofertas_fila ON afiliados.ofertas_fila
  FOR UPDATE TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com')
  WITH CHECK (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

DROP POLICY IF EXISTS admin_delete_ofertas_fila ON afiliados.ofertas_fila;
CREATE POLICY admin_delete_ofertas_fila ON afiliados.ofertas_fila
  FOR DELETE TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

-- ofertas_curadas
DROP POLICY IF EXISTS admin_insert_ofertas_curadas ON afiliados.ofertas_curadas;
CREATE POLICY admin_insert_ofertas_curadas ON afiliados.ofertas_curadas
  FOR INSERT TO authenticated
  WITH CHECK (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

DROP POLICY IF EXISTS admin_update_ofertas_curadas ON afiliados.ofertas_curadas;
CREATE POLICY admin_update_ofertas_curadas ON afiliados.ofertas_curadas
  FOR UPDATE TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com')
  WITH CHECK (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

DROP POLICY IF EXISTS admin_delete_ofertas_curadas ON afiliados.ofertas_curadas;
CREATE POLICY admin_delete_ofertas_curadas ON afiliados.ofertas_curadas
  FOR DELETE TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

-- config_redes
DROP POLICY IF EXISTS admin_insert_config_redes ON afiliados.config_redes;
CREATE POLICY admin_insert_config_redes ON afiliados.config_redes
  FOR INSERT TO authenticated
  WITH CHECK (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

DROP POLICY IF EXISTS admin_update_config_redes ON afiliados.config_redes;
CREATE POLICY admin_update_config_redes ON afiliados.config_redes
  FOR UPDATE TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com')
  WITH CHECK (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

DROP POLICY IF EXISTS admin_delete_config_redes ON afiliados.config_redes;
CREATE POLICY admin_delete_config_redes ON afiliados.config_redes
  FOR DELETE TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

-- Storage: preserva SELECT público e limita INSERT / UPDATE / DELETE ao admin.
DROP POLICY IF EXISTS ofertas_imagens_authenticated_upload ON storage.objects;
DROP POLICY IF EXISTS ofertas_imagens_authenticated_update ON storage.objects;
DROP POLICY IF EXISTS ofertas_imagens_authenticated_delete ON storage.objects;

DROP POLICY IF EXISTS admin_upload_ofertas_imagens ON storage.objects;
CREATE POLICY admin_upload_ofertas_imagens ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'ofertas-imagens'
    AND lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com'
  );

DROP POLICY IF EXISTS admin_update_ofertas_imagens ON storage.objects;
CREATE POLICY admin_update_ofertas_imagens ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'ofertas-imagens'
    AND lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com'
  )
  WITH CHECK (
    bucket_id = 'ofertas-imagens'
    AND lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com'
  );

DROP POLICY IF EXISTS admin_delete_ofertas_imagens ON storage.objects;
CREATE POLICY admin_delete_ofertas_imagens ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'ofertas-imagens'
    AND lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com'
  );

COMMIT;

NOTIFY pgrst, 'reload config';
