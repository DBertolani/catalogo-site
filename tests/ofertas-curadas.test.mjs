import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const catalogUtils = require("../shared/catalog-utils.js");
import { filtrarOfertasVigentes } from "../functions/api/ofertas-curadas.js";

test("filtra expira_em vencido e preserva expira_em das ofertas vigentes", () => {
  const agora = Date.parse("2026-12-18T15:00:00.000Z");
  const rows = [
    { codigo_publico: "vencida", ativo: true, expira_em: "2026-12-18T14:59:59.000Z" },
    { codigo_publico: "vigente", ativo: true, expira_em: "2026-12-18T15:00:01.000Z" }
  ];
  const vigentes = filtrarOfertasVigentes(rows, agora);
  assert.deepEqual(vigentes.map(row => row.codigo_publico), ["vigente"]);
  assert.equal(vigentes[0].expira_em, "2026-12-18T15:00:01.000Z");
});

test("validade_ate permanece vigente até 23:59:59.999 em Brasília", () => {
  const antesDoCorte = Date.parse("2026-12-19T02:59:59.999Z");
  const depoisDoCorte = Date.parse("2026-12-19T03:00:00.000Z");
  const row = { ativo: true, validade_ate: "2026-12-18", expira_em: null };
  assert.equal(filtrarOfertasVigentes([row], antesDoCorte).length, 1);
  assert.equal(filtrarOfertasVigentes([row], depoisDoCorte).length, 0);
  assert.equal(catalogUtils.ofertaExpirada(row, antesDoCorte), false);
  assert.equal(catalogUtils.ofertaExpirada(row, depoisDoCorte), true);
});

test("aplica o primeiro vencimento entre validade civil e expiração operacional", () => {
  const agora = Date.parse("2026-12-18T15:00:00.000Z");
  assert.equal(filtrarOfertasVigentes([{ ativo: true, validade_ate: "2026-12-19", expira_em: "2026-12-18T14:59:59.000Z" }], agora).length, 0);
  assert.equal(filtrarOfertasVigentes([{ ativo: true, validade_ate: "2026-12-18", expira_em: "2026-12-20T00:00:00.000Z" }], agora).length, 1);
});
