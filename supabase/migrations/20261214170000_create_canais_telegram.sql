-- Cadastro e cursor de coleta dos canais públicos do Telegram.
-- A tabela é privada: somente a conta administradora pode consultar ou gerenciar canais.

BEGIN;

CREATE TABLE IF NOT EXISTS afiliados.canais_telegram (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL CHECK (length(btrim(nome)) > 0),
  username text NOT NULL CHECK (username ~ '^[A-Za-z0-9_]{5,32}$' AND username = lower(username)),
  rede_padrao text NOT NULL DEFAULT 'outros'
    CHECK (rede_padrao IN ('awin', 'magalu', 'lomadee', 'shopee', 'mercadolivre', 'amazon', 'outros')),
  ultimo_post_id bigint NOT NULL DEFAULT 0 CHECK (ultimo_post_id >= 0),
  ativo boolean NOT NULL DEFAULT true,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS canais_telegram_username_lower_uidx
  ON afiliados.canais_telegram (lower(username));

CREATE INDEX IF NOT EXISTS canais_telegram_ativos_idx
  ON afiliados.canais_telegram (ativo, atualizado_em);

ALTER TABLE afiliados.canais_telegram ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE afiliados.canais_telegram FROM PUBLIC;
REVOKE ALL ON TABLE afiliados.canais_telegram FROM anon;
REVOKE ALL ON TABLE afiliados.canais_telegram FROM authenticated;
GRANT USAGE ON SCHEMA afiliados TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE afiliados.canais_telegram TO authenticated, service_role;

DROP POLICY IF EXISTS canais_telegram_admin_select ON afiliados.canais_telegram;
CREATE POLICY canais_telegram_admin_select
  ON afiliados.canais_telegram
  FOR SELECT TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

DROP POLICY IF EXISTS canais_telegram_admin_insert ON afiliados.canais_telegram;
CREATE POLICY canais_telegram_admin_insert
  ON afiliados.canais_telegram
  FOR INSERT TO authenticated
  WITH CHECK (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

DROP POLICY IF EXISTS canais_telegram_admin_update ON afiliados.canais_telegram;
CREATE POLICY canais_telegram_admin_update
  ON afiliados.canais_telegram
  FOR UPDATE TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com')
  WITH CHECK (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

DROP POLICY IF EXISTS canais_telegram_admin_delete ON afiliados.canais_telegram;
CREATE POLICY canais_telegram_admin_delete
  ON afiliados.canais_telegram
  FOR DELETE TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'danilobertolani@gmail.com');

COMMIT;
