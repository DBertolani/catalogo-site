-- Preserva a origem da foto nativa do Telegram na fila e na curadoria.
BEGIN;

ALTER TABLE afiliados.ofertas_fila
  DROP CONSTRAINT IF EXISTS ofertas_fila_imagem_origem_check;
ALTER TABLE afiliados.ofertas_fila
  ADD CONSTRAINT ofertas_fila_imagem_origem_check
  CHECK (imagem_origem = ANY (ARRAY[
    'upload_admin', 'link_colado', 'pagina_oferta', 'logo_anunciante',
    'logo_deab', 'nenhuma', 'capa_vitrine', 'telegram_post'
  ]));

ALTER TABLE afiliados.ofertas_curadas
  DROP CONSTRAINT IF EXISTS ofertas_curadas_imagem_tipo_check;
ALTER TABLE afiliados.ofertas_curadas
  ADD CONSTRAINT ofertas_curadas_imagem_tipo_check
  CHECK (imagem_tipo = ANY (ARRAY[
    'manual_upload', 'manual_url', 'promocao', 'logo_anunciante',
    'logo_deab', 'capa_vitrine', 'telegram_post'
  ]));

-- Operação atômica: remove somente pendências e reinicia apenas canais ativos.
CREATE OR REPLACE FUNCTION afiliados.limpar_fila_telegram_pendentes()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = afiliados, pg_temp
AS $$
DECLARE
  removidos integer := 0;
  canais_reiniciados integer := 0;
BEGIN
  DELETE FROM afiliados.ofertas_fila
  WHERE status = 'pendente';
  GET DIAGNOSTICS removidos = ROW_COUNT;

  UPDATE afiliados.canais_telegram
  SET ultimo_post_id = 0,
      atualizado_em = now()
  WHERE ativo IS TRUE;
  GET DIAGNOSTICS canais_reiniciados = ROW_COUNT;

  RETURN jsonb_build_object(
    'rascunhos_removidos', removidos,
    'canais_reiniciados', canais_reiniciados
  );
END;
$$;

REVOKE ALL ON FUNCTION afiliados.limpar_fila_telegram_pendentes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION afiliados.limpar_fila_telegram_pendentes() TO service_role;

COMMIT;
