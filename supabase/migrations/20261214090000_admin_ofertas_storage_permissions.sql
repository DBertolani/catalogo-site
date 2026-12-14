-- Permissões mínimas para o painel autenticado e upload público de imagens.
-- As políticas RLS já existentes continuam controlando as linhas acessíveis.

GRANT USAGE ON SCHEMA afiliados TO anon, authenticated;

GRANT SELECT ON TABLE afiliados.config_redes TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE afiliados.config_redes, afiliados.ofertas_fila, afiliados.ofertas_curadas
  TO authenticated;
GRANT SELECT ON TABLE afiliados.cliques_log TO authenticated;
GRANT INSERT ON TABLE afiliados.cliques_log TO anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE afiliados.cliques_log_id_seq TO anon, authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'ofertas-imagens',
  'ofertas-imagens',
  true,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'ofertas_imagens_public_read'
  ) THEN
    CREATE POLICY ofertas_imagens_public_read
      ON storage.objects FOR SELECT TO public
      USING (bucket_id = 'ofertas-imagens');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'ofertas_imagens_authenticated_upload'
  ) THEN
    CREATE POLICY ofertas_imagens_authenticated_upload
      ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'ofertas-imagens');
  END IF;
END
$$;

NOTIFY pgrst, 'reload config';
