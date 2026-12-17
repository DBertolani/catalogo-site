import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { __test } from "../functions/_utils/offer-images.js";
import { __test as enrichTest } from "../scripts/enrich-offer-images.mjs";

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
test("workflow tem schedule de 6 horas, dispatch, force_recheck, dry_run e concorrência", async () => {
  const source = await readFile(new URL("../.github/workflows/enrich-offer-images.yml", import.meta.url), "utf8");
  assert.match(source, /workflow_dispatch/);
  assert.match(source, /force_recheck/);
  assert.match(source, /0 \*\/6 \* \* \*/);
  assert.match(source, /dry_run/);
  assert.match(source, /concurrency:/);
});
test("miniaturas publicadas recebem imagem da oferta, no-referrer e fallback", async () => {
  const source = await readFile(new URL("../admin/admin.js", import.meta.url), "utf8");
  assert.match(source, /publicRow\?\.imagem_url \|\| row\.imagem_url/);
  assert.match(source, /referrerPolicy = "no-referrer"/);
  assert.match(source, /Imagem indisponível/);
  assert.doesNotMatch(source, /maxBatches|skipIds/);
});

test("preserva fotos reais mlcdn e Telegram contra logo de loja ou fallback", () => {
  const magaluLogo = "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical_fundo_claro.png";
  for (const old of [
    "https://a-static.mlcdn.com.br/470x352/produto/loja/123/foto.jpeg",
    "https://cdn4.telesco.pe/file/telegram-photo.jpg"
  ]) {
    assert.equal(enrichTest.healthyExistingImage(old), true);
    assert.equal(enrichTest.canReplaceImage(old, magaluLogo, "official_store_logo"), false);
    assert.equal(enrichTest.canReplaceImage(old, "https://ofertasincriveis.deab.com.br/logo.png", "deab_fallback"), false);
  }
});
test("bloqueia catalog_product quando o anunciante é de outra loja", () => {
  const item = { titulo: "Ar Condicionado Electrolux Inverter 12000 BTU", anunciante: "Carrefour" };
  assert.equal(enrichTest.scoreProduct(item, "Ar Condicionado Electrolux Inverter 12000 BTU", "Magazine Luiza"), 0);
  assert.equal(enrichTest.healthyExistingImage("https://carrefourbr.vtexassets.com/produto.jpg", "Magazine Luiza"), false);
  assert.equal(enrichTest.sameAdvertiser("Magazine Luiza", "magazineluiza.com.br"), true);
});
test("bloqueia catalog_product para cupom, outlet e campanhas genéricas", () => {
  const item = { titulo: "Camiseta Malwee Algodão", anunciante: "Malwee" };
  for (const title of ["Outlet Malwee Até 50% OFF", "6% de desconto no site todo com o uso do cupom", "Cupom 10% OFF", "Seleção Ofertas Magalu"]) {
    assert.equal(enrichTest.genericOfferTitle(title), true);
    assert.equal(enrichTest.scoreProduct(item, title, "Malwee"), 0);
  }
});
test("identifica domínio de DL Comercio e Gazin sem inferir pelo título", () => {
  assert.equal(enrichTest.sameAdvertiser("Dl Comercio E Industria De Produtos Eletronicos Lt", "Xiaomi"), true);
  assert.equal(enrichTest.sameAdvertiser("Gazin", "gazin.com.br"), true);
  assert.equal(enrichTest.sameAdvertiser("", "Gazin"), false);
});
test("script de rollback exige compare-and-swap e só aceita fotos antigas mlcdn/Telegram", async () => {
  const source = await readFile(new URL("../scripts/restore-regressed-offer-images.mjs", import.meta.url), "utf8");
  assert.match(source, /a-static\.mlcdn\.com\.br/);
  assert.match(source, /telesco\.pe/);
  assert.match(source, /imagem_url.*eq\./);
  assert.match(source, /--apply/);
  assert.match(source, /faviconV2/);
});
