-- Permissões explícitas para os fluxos server-side do Telegram no schema afiliados.
-- service_role possui BYPASSRLS; estes GRANTs complementam o acesso SQL às tabelas.
BEGIN;

GRANT USAGE ON SCHEMA afiliados TO service_role;

GRANT SELECT, INSERT, UPDATE
  ON TABLE afiliados.ofertas_fila
  TO service_role;

GRANT SELECT, INSERT, UPDATE
  ON TABLE afiliados.ofertas_curadas
  TO service_role;

GRANT SELECT, INSERT, UPDATE
  ON TABLE afiliados.ofertas
  TO service_role;

GRANT USAGE, SELECT
  ON ALL SEQUENCES IN SCHEMA afiliados
  TO service_role;

COMMIT;
