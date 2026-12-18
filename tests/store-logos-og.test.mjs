import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { STORE_LOGO_ENTRIES, storeLogoPath, storeLogoUrl, storeLogoSlug } from "../shared/store-logos.mjs";
import { onRequest as catalogoRequest, __test as catalogoTest } from "../functions/catalogo.js";
import { onRequest as ofertasRequest } from "../functions/Ofertas.js";
import { __test as productPageTest } from "../functions/p/[id].js";
import { resolveLomadeeImage } from "../functions/_utils/offer-images.js";
import { __test as enrichImagesTest } from "../scripts/enrich-offer-images.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(await readFile(path.join(root, "config/logos-og.json"), "utf8"));
const template = `<!doctype html><html><head>
<title>Original</title>
<meta name="description" content="Original">
<meta property="og:title" content="Original">
<meta property="og:description" content="Original">
<meta property="og:image" content="https://old.example/logo.png">
<meta property="og:image:alt" content="Original">
<meta property="og:url" content="https://ofertasincriveis.deab.com.br/catalogo">
<meta name="twitter:title" content="Original">
<meta name="twitter:description" content="Original">
<meta name="twitter:image" content="https://old.example/logo.png">
<link rel="canonical" href="https://ofertasincriveis.deab.com.br/catalogo">
</head><body>Catálogo</body></html>`;

test("manifesto, módulo compartilhado e 50 arquivos físicos correspondem exatamente", async () => {
  assert.equal(manifest.total, 50);
  assert.equal(STORE_LOGO_ENTRIES.length, 50);
  assert.deepEqual(STORE_LOGO_ENTRIES.map(x => x.slug).sort(), manifest.lojas.map(x => x.slug).sort());
  for (const loja of manifest.lojas) {
    const filename = path.join(root, "assets", "img", "logos-og", loja.slug + "-og.png");
    const bytes = await readFile(filename);
    assert.ok(bytes.length > 0, loja.slug + " vazio");
    assert.deepEqual([...bytes.subarray(0, 8)], [137,80,78,71,13,10,26,10], loja.slug + " não é PNG");
    assert.equal(bytes.toString("ascii", 12, 16), "IHDR", loja.slug + " sem IHDR");
    assert.equal(bytes.readUInt32BE(16), 600, loja.slug + " largura");
    assert.equal(bytes.readUInt32BE(20), 600, loja.slug + " altura");
  }
});

test("normaliza aliases e nomes com acentos para a URL local versionada", () => {
  const cases = [
    ["Camisaria Colombo", "camisaria-colombo"], ["Malwee", "malwee"],
    ["Gazin", "gazin"], ["Magazine Luiza", "magazine-luiza"],
    ["Magalu", "magazine-luiza"], ["KaBuM!", "kabum"], ["KaBuM! BR", "kabum"],
    ["Fast Shop", "fastshop"], ["Xiaomi BR", "xiaomi"], ["Redmi", "xiaomi"],
    ["FATOR 5", "fator-5"], ["O Boticário", "boticario"],
    ["Concórdia Informática", "concordia-informatica"], ["Friopeças", "friopecas"]
  ];
  for (const [name, slug] of cases) {
    assert.equal(storeLogoSlug(name), slug, name);
    assert.equal(storeLogoPath(name), `/assets/img/logos-og/${slug}-og.png?v=1`);
    assert.equal(storeLogoUrl(name), `https://ofertasincriveis.deab.com.br/assets/img/logos-og/${slug}-og.png?v=1`);
  }
});

test("página de filtro usa OG/Twitter local 600x600 para lojas mapeadas", async () => {
  const names = ["Camisaria Colombo", "Malwee", "Gazin", "Magazine Luiza", "KaBuM!", "Fast Shop", "Xiaomi", "FATOR 5", "O Boticário", "Concórdia Informática", "Friopeças"];
  for (const name of names) {
    const response = await catalogoRequest({
      request: new Request("https://ofertasincriveis.deab.com.br/catalogo?loja=" + encodeURIComponent(name)),
      env: { ASSETS: { fetch: async () => new Response(template, { headers: { "Content-Type": "text/html; charset=utf-8" } }) } }
    });
    const html = await response.text();
    const image = storeLogoUrl(name);
    assert.equal(response.status, 200);
    assert.ok(html.includes(`property="og:image" content="${image}"`), name);
    assert.ok(html.includes(`property="og:image:secure_url" content="${image}"`), name);
    assert.match(html, /property="og:image:width" content="600"/);
    assert.match(html, /property="og:image:height" content="600"/);
    assert.match(html, /property="og:image:type" content="image\/png"/);
    assert.ok(html.includes(`name="twitter:image" content="${image}"`), name);
    assert.doesNotMatch(html, /mitiendanube|faviconV2/i);
  }
});

test("rota /Ofertas usa logo local e não altera fallback de loja fora do mapa", async () => {
  const response = await ofertasRequest({
    request: new Request("https://ofertasincriveis.deab.com.br/Ofertas?loja=Friopeças"),
    env: { ASSETS: { fetch: async () => new Response(template) } }
  });
  const html = await response.text();
  assert.ok(html.includes(`property="og:image" content="${storeLogoUrl("Friopeças")}"`));
  assert.equal(await catalogoTest.resolveLogo({}, "Loja sem mapeamento"), "https://ofertasincriveis.deab.com.br/logo.png");
});

test("catálogo visual preserva foto real e disponibiliza logo OG local como fallback", async () => {
  await import("../shared/catalog-utils.js");
  const utils = globalThis.DEABCatalogUtils;
  assert.ok(utils, "DEABCatalogUtils não foi inicializado");
  const product = { anunciante: "Malwee", titulo: "Produto sem foto" };
  const fallback = utils.logoFallbacksProduto(product);
  assert.ok(fallback.includes(storeLogoUrl("Malwee")));
  for (const entry of STORE_LOGO_ENTRIES) {
    assert.equal(utils.logoLocalMarcaProduto({ anunciante: entry.nome }), storeLogoUrl(entry.nome), entry.nome);
  }
  assert.equal(utils.logoLocalMarcaProduto({ anunciante: "O Boticário" }), storeLogoUrl("O Boticário"));
  assert.equal(utils.imagemPrincipalProduto({ imagem_url: "https://cdn.example/produto.jpg", anunciante: "Malwee" }), "https://cdn.example/produto.jpg");
});

function validPng600() {
  const bytes = new Uint8Array(32);
  bytes.set([137,80,78,71,13,10,26,10], 0);
  bytes.set([73,72,68,82], 12);
  new DataView(bytes.buffer).setUint32(16, 600);
  new DataView(bytes.buffer).setUint32(20, 600);
  return bytes;
}

test("página de produto mantém foto real válida antes de qualquer logo", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(validPng600(), { headers: { "Content-Type": "image/png" } });
  try {
    const result = await productPageTest.escolherImagemOpenGraph({
      nome: "Produto de teste", imagem: "https://cdn.example/produto-real.png", lojaParceira: "Malwee"
    });
    assert.equal(result.url, "https://cdn.example/produto-real.png");
    assert.equal(result.mime, "image/png");
  } finally { globalThis.fetch = originalFetch; }
});

test("página de produto sem foto válida usa logo local 600x600 da loja mapeada", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(validPng600(), { headers: { "Content-Type": "image/png" } });
  try {
    const result = await productPageTest.escolherImagemOpenGraph({ nome: "Produto de teste", lojaParceira: "Malwee" });
    assert.equal(result.url, storeLogoUrl("Malwee"));
    assert.equal(result.mime, "image/png");
    const html = productPageTest.gerarHtmlProduto({ id: "produto-teste", nome: "Produto", lojaParceira: "Malwee", preco: 100, linkAfiliado: "https://loja.example/produto" }, "https://ofertasincriveis.deab.com.br/p/produto-teste", result.url, result.mime);
    assert.match(html, /property="og:image:width" content="600"/);
    assert.match(html, /property="og:image:height" content="600"/);
  } finally { globalThis.fetch = originalFetch; }
});

test("resolvedores de oferta e script de enriquecimento usam o arquivo OG local como fallback", async () => {
  const result = await resolveLomadeeImage({
    campaign: { loja: "Malwee", title: "Cupom Malwee" },
    advertiser: { nome: "Malwee" },
    env: { __NO_EXTERNAL_IMAGE_FETCH: true }
  });
  assert.equal(result.url, storeLogoUrl("Malwee"));
  assert.equal(await enrichImagesTest.localStoreLogo("Malwee"), storeLogoUrl("Malwee"));
});
