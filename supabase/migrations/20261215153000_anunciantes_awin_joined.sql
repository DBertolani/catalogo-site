BEGIN;
CREATE TABLE IF NOT EXISTS afiliados.anunciantes_awin (
  advertiser_id bigint PRIMARY KEY,
  publisher_id bigint NOT NULL DEFAULT 750521 CHECK (publisher_id = 750521),
  nome text NOT NULL CHECK (length(btrim(nome)) > 0),
  display_url text,
  dominios_validos text[] NOT NULL DEFAULT '{}',
  ativo boolean NOT NULL DEFAULT true,
  sincronizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_anunciantes_awin_ativo_nome
  ON afiliados.anunciantes_awin (ativo, nome);
ALTER TABLE afiliados.anunciantes_awin ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE afiliados.anunciantes_awin FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE afiliados.anunciantes_awin TO service_role;
COMMIT;
NOTIFY pgrst, 'reload config';
