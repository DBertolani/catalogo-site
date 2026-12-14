-- Corrige privilégios necessários à RPC administrativa de limpeza do Telegram.
-- O cursor ultimo_post_id pertence a canais_telegram (não a config_redes).
BEGIN;

GRANT DELETE ON TABLE afiliados.ofertas_fila TO service_role;
GRANT SELECT, UPDATE ON TABLE afiliados.config_redes TO service_role;
GRANT SELECT, UPDATE ON TABLE afiliados.canais_telegram TO service_role;

-- Reafirma a execução exclusiva pela chave administrativa do backend.
REVOKE ALL ON FUNCTION afiliados.limpar_fila_telegram_pendentes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION afiliados.limpar_fila_telegram_pendentes() TO service_role;

COMMIT;
