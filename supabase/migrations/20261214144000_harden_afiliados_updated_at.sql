-- Restringe o search_path da trigger function para evitar resolução por schemas não confiáveis.
ALTER FUNCTION afiliados.set_updated_at() SET search_path = pg_catalog;
