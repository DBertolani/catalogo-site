-- Preserva a lista de cupons adicionais das vitrines Magalu recebidas pelo Telegram.
BEGIN;

ALTER TABLE afiliados.ofertas_fila
  ADD COLUMN IF NOT EXISTS cupons_adicionais text[];

ALTER TABLE afiliados.ofertas_curadas
  ADD COLUMN IF NOT EXISTS cupons_adicionais text[];

COMMIT;
