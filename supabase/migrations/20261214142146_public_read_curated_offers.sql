-- A leitura pública é limitada pela política RLS existente a ofertas_curadas.ativo = true.
GRANT SELECT ON TABLE afiliados.ofertas_curadas TO anon;
NOTIFY pgrst, 'reload config';
