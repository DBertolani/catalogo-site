import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { __test } from "../functions/_utils/offer-images.js";

test("remove ruídos promocionais e preços antes de pesquisar imagem", () => {
  assert.equal(__test.cleanProductTitle("LANÇAMENTO: Robot Vacuum S40C", "Xiaomi"), "Xiaomi Robot Vacuum S40C");
  assert.equal(__test.cleanProductTitle("PROMOÇÃO: Redmi A3 128GB por R$ 919,99 à vista", "Xiaomi"), "Redmi A3 128GB");
  assert.equal(__test.cleanProductTitle("10% OFF: Fone Bluetooth por R$ 99,90 sem juros 2026.12"), "Fone Bluetooth");
  assert.equal(__test.cleanProductTitle("1 por R$ 20,00 e 2 por R$ 35,00: Camiseta Malwee"), "Camiseta Malwee");
  assert.equal(__test.cleanProductTitle("Ar-Condicionado Prime Air Portátil 12000BTUs Frio PRIME12FO - Britânia", "Britânia"), "PRIME12FO Britânia");
});
test("reconhece lojas e marcas pelo anunciante e pelo título", () => {
  assert.equal(__test.domainFor("Mi Brasil"), "mi.com");
  assert.equal(__test.domainFor("Malwee"), "malwee.com.br");
  assert.equal(__test.domainFor("Gazin"), "gazin.com.br");
  assert.equal(__test.domainFor("Camisaria Colombo"), "camisariacolombo.com.br");
  assert.equal(__test.domainFor("Lojas Colombo"), "colombo.com.br");
  assert.equal(__test.domainFor("Britânia"), "britania.com.br");
  assert.equal(__test.domainFor("Brastemp"), "brastemp.com.br");
  assert.equal(__test.domainFor("Motorola"), "motorola.com.br");
  assert.equal(__test.domainFor("Moto BR"), "motorola.com.br");
  assert.equal(__test.domainFor("DL Comércio"), "mi.com");
  assert.equal(__test.domainFor("Mobly"), "mobly.com.br");
  assert.equal(__test.domainFor("MadeiraMadeira"), "madeiramadeira.com.br");
  assert.equal(__test.domainFor("Magazine Luiza"), "magazineluiza.com.br");
  assert.equal(__test.domainFor("Magalu"), "magazineluiza.com.br");
  assert.equal(__test.domainFor("Shopinfo"), "shopinfo.com.br");
  assert.equal(__test.detectAdvertiser({ domain: "shopinfo.com.br" }).domain, "shopinfo.com.br");
  assert.equal(__test.detectAdvertiser({titulo:"Robot Vacuum S40C Xiaomi"}).domain, "mi.com");
});
test("permite validar logo raster faviconV2 e logos nomeados logo.png", () => {
  assert.equal(__test.generic("https://t3.gstatic.com/faviconV2?size=256"), true);
  assert.equal(__test.generic("https://loja.com.br/assets/logo.png"), false);
  assert.equal(__test.generic("https://ofertasincriveis.deab.com.br/logo.png"), true);
});

test("resolve domínio e nome de loja para ofertas com anunciante genérico", async () => {
  const source = await readFile(new URL("../functions/api/produtos-v2.js", import.meta.url), "utf8");
  assert.match(source, /advertiserDomain/);
  assert.match(source, /loja parceira\|parceiro\|anunciante lomadee/);
  assert.match(source, /kappesberg\.com/);
  assert.match(source, /xiaomi\.com/);
});

test("enriquecimento não depende da coluna opcional imagem_origem no banco", async () => {
  const source = await readFile(new URL("../functions/api/reprocess-pending-images.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /imagem_origem/);
  assert.match(source, /imagem_url:url/);
});

test("reprocessamento inclui Magalu e marca favicon Google como pendente", async () => { const source = await readFile(new URL("../functions/api/reprocess-pending-images.js", import.meta.url), "utf8"); assert.doesNotMatch(source, /rede:"not\\.eq\\.magalu"/); assert.ok(source.includes("faviconV2")); });
test("painel percorre lotes sequenciais com skip de itens processados e limite de segurança", async () => { const source = await readFile(new URL("../admin/admin.js", import.meta.url), "utf8"); assert.match(source, /const maxBatches=20/); assert.match(source, /limit:5,skip:\[\.\.\.skipIds\]/); assert.match(source, /nextOffset/); });
