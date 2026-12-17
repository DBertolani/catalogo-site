import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { __test } from "../functions/_utils/offer-images.js";

test("limpa ruídos promocionais do título do produto", () => {
  assert.equal(__test.cleanProductTitle("LANÇAMENTO: Robot Vacuum S40C", "Xiaomi"), "Xiaomi Robot Vacuum S40C");
  assert.equal(__test.cleanProductTitle("PROMOÇÃO: Redmi A3 128GB por R$ 919,99 à vista", "Xiaomi"), "Redmi A3 128GB");
  assert.equal(__test.cleanProductTitle("10% OFF: Fone Bluetooth por R$ 99,90 sem juros 2026.12"), "Fone Bluetooth");
});
test("mapeia apenas aliases exatos e não associa Moto BR à Motorola", () => {
  assert.equal(__test.domainFor("Motorola"), "motorola.com.br");
  assert.equal(__test.domainFor("Moto BR"), "");
  assert.equal(__test.domainFor("Malwee"), "malwee.com.br");
  assert.equal(__test.domainFor("Mi Brasil"), "mi.com");
  assert.equal(__test.domainFor("Moto BR Oficial"), "");
  assert.equal(__test.detectAdvertiser({titulo:"Robot Vacuum Xiaomi"}).domain, "");
  assert.equal(__test.detectAdvertiser({anunciante:"Moto BR"}).domain, "");
  assert.equal(__test.detectAdvertiser({targetUrl:"https://lmdee.link/click"}).domain, "");
});
test("descarta favicon Google, SVG e imagens genéricas", () => {
  assert.equal(__test.generic("https://t3.gstatic.com/faviconV2?size=256"), true);
  assert.equal(__test.generic("https://loja.com.br/assets/logo.png"), false);
  assert.equal(__test.generic("https://ofertasincriveis.deab.com.br/logo.png"), true);
});
test("rota Pages só dispara o workflow, sem parse ou busca de imagens", async () => {
  const source = await readFile(new URL("../functions/api/reprocess-pending-images.js", import.meta.url), "utf8");
  assert.match(source, /GITHUB_WORKFLOW_TOKEN/);
  assert.match(source, /actions\/workflows\/enrich-offer-images\.yml\/dispatches/);
  assert.doesNotMatch(source, /resolvePendingOfferImage|JSON\.parse|fetchChannelPosts|tgme_widget_message_photo_wrap/);
});
test("enriquecedor Node usa secrets já existentes e só grava imagem_url", async () => {
  const source = await readFile(new URL("../scripts/enrich-offer-images.mjs", import.meta.url), "utf8");
  assert.match(source, /SUPABASE_SERVICE_KEY/);
  assert.match(source, /LOMADEE_API_KEY/);
  assert.doesNotMatch(source, /imagem_origem/);
  assert.match(source, /tgme_widget_message_photo_wrap/);
  assert.match(source, /}, 8000\)/);
  assert.match(source, /ofertas_fila/);
  assert.match(source, /ofertas/);
});
test("workflow tem schedule horário, dispatch, force_recheck e concorrência", async () => {
  const source = await readFile(new URL("../.github/workflows/enrich-offer-images.yml", import.meta.url), "utf8");
  assert.match(source, /workflow_dispatch/);
  assert.match(source, /force_recheck/);
  assert.match(source, /0 \* \* \* \*/);
  assert.match(source, /concurrency:/);
});
test("miniaturas publicadas recebem imagem da oferta, no-referrer e fallback", async () => {
  const source = await readFile(new URL("../admin/admin.js", import.meta.url), "utf8");
  assert.match(source, /publicRow\?\.imagem_url \|\| row\.imagem_url/);
  assert.match(source, /referrerPolicy = "no-referrer"/);
  assert.match(source, /Imagem indisponível/);
  assert.doesNotMatch(source, /maxBatches|skipIds/);
});
