import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = path => readFile(resolve(root, path), "utf8");

test("APIs públicas consultam afiliados.lojas_logos e expõem nome_amigavel/logo_url", async () => {
  const [curated, products] = await Promise.all([
    read("functions/api/ofertas-curadas.js"),
    read("functions/api/produtos-v2.js")
  ]);
  for (const source of [curated, products]) {
    assert.match(source, /rest\/v1\/lojas_logos/);
    assert.match(source, /nome_amigavel/);
    assert.match(source, /logo_url/);
    assert.match(source, /SUPABASE_SERVICE_ROLE_KEY \|\| env\.SUPABASE_SERVICE_KEY/);
  }
  assert.match(curated, /anunciante: friendlyName/);
  assert.match(products, /nome_amigavel: store\?\.nome_amigavel/);
  assert.match(curated, /xiaomi\|redmi\|poco\|mibrasil\|dlcomercio/);
});

test("painel administrativo resolve nome_amigavel pelo endpoint autenticado de logos", async () => {
  const admin = await read("admin/admin.js");
  assert.match(admin, /storeLogoRequest\("GET"\)/);
  assert.match(admin, /const friendlyName = store\?\.nome_amigavel \|\| row\.anunciante/);
  assert.match(admin, /dlcomercioeindustriadeprodutoseletronicoslt/);
  assert.match(admin, /anunciante: friendlyName/);
  assert.doesNotMatch(admin, /supabase\.from\("lojas_logos"\)/);
});

test("Ofertas usa nome_amigavel antes do fallback Loja Parceira e mescla fotos reais de duplicatas", async () => {
  const page = await read("Ofertas.html");
  assert.ok(page.includes("window.DEABCatalogUtils.sanitizarNomeLoja(produto.nome_amigavel, produto.link_afiliado || produto.url_destino)"));
  assert.match(page, /produto\.nome_amigavel \|\| produto\.anunciante/);
  assert.match(page, /function mesclarImagemOferta\(existente, incoming\)/);
  assert.match(page, /incomingHasPhoto && !existingHasPhoto/);
  assert.match(page, /isNomeLojaGenerico/);
  assert.match(page, /incoming\.nome_amigavel \|\| incoming\.loja/);
  assert.match(page, /mesclarImagemOferta\(existente, item\)/);
});

test("Ofertas normaliza Magalu e Magazine Luiza na URL e na comparação do filtro", async () => {
  const [shared, page] = await Promise.all([
    read("shared/catalog-utils.js"),
    read("Ofertas.html")
  ]);
  assert.ok(shared.includes('function normalizarChaveLoja(valor, link = "")'));
  assert.match(page, /window\\.DEABCatalogUtils\\.sanitizarNomeLoja\\(produto\\.nome_amigavel, produto\\.link_afiliado \\|\\| produto\\.url_destino\\)/);
  assert.ok(page.includes("normalizarChaveLoja(value) === catalogUtils.normalizarChaveLoja(requestedStore)"));
  assert.ok(page.includes("normalizarChaveLoja(item.loja)===catalogUtils.normalizarChaveLoja(filterStore)"));
});

test("fallback Magalu prioriza logo_influ_magalu, não companieslogo MGLU3", async () => {
  const [curated, products, shared, page] = await Promise.all([
    read("functions/api/ofertas-curadas.js"),
    read("functions/api/produtos-v2.js"),
    read("shared/catalog-utils.js"),
    read("Ofertas.html")
  ]);
  for (const source of [curated, products, shared]) {
    assert.match(source, /logo_influ_magalu_original_vertical/);
    assert.doesNotMatch(source, /companieslogo\.com\/img\/orig\/MGLU3/);
  }
  assert.match(page, /const logoConfigurado = produto\.logo_url/);
  assert.match(page, /catalogUtils\.logoFallbacksProduto\(\{ \.\.\.produtoComLoja, logo_url: produto\.logo_url \}\)/);
  assert.match(page, /const imagemFallbacks = logoConfigurado/);
});

test("imagens externas usam no-referrer e logos são contidas com respiro", async () => {
  const page = await read("Ofertas.html");
  assert.match(page, /image\.referrerPolicy='no-referrer'/);
  assert.match(page, /modalImage\.referrerPolicy = 'no-referrer'/);
  assert.match(page, /\.card-img\.is-store-logo\s*\{[^}]*padding:\s*24px;[^}]*object-fit:\s*contain/s);
  assert.match(page, /image\.onerror\s*=\s*\(\)\s*=>/);
});

test("APIs públicas mantêm Cache-Control no-store", async () => {
  const [curated, products] = await Promise.all([
    read("functions/api/ofertas-curadas.js"),
    read("functions/api/produtos-v2.js")
  ]);
  assert.match(curated, /Cache-Control.*no-store/);
  assert.match(products, /Cache-Control.*no-store/);
});

test("página inicial aplica no-referrer e não amplia logos de fallback", async () => {
  const index = await read("index.html");
  assert.match(index, /img\.referrerPolicy\s*=\s*['"]no-referrer['"]/);
  assert.match(index, /imagemEhLogo/);
  assert.match(index, /is-store-logo/);
  assert.match(index, /produto\.nome_amigavel/);
  assert.match(index, /imagemPrincipalProduto\(produto\)/);
  assert.match(index, /\.card-img\.is-store-logo\s*\{[^}]*object-fit:\s*contain/s);
});
