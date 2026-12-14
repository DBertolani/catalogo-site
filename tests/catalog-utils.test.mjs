import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  sanitizarNomeLoja, descricaoComercial, mapearDescricaoProduto,
  deduplicarProdutosCatalogo, lerLojaDaUrl, urlComFiltroLoja
} = require("../shared/catalog-utils.js");

test("filtro Loja aceita nomes de anunciantes e descarta frases, minúsculas e nomes excessivos", () => {
  assert.equal(sanitizarNomeLoja("Magazine Luiza"), "Magazine Luiza");
  assert.equal(sanitizarNomeLoja("Amazon"), "Amazon");
  assert.equal(sanitizarNomeLoja("acabamento reforçado e apelo decorativo"), "");
  assert.equal(sanitizarNomeLoja("loja oficial magazine"), "");
  assert.equal(sanitizarNomeLoja("Nome de anunciante com texto longo demais para aparecer no filtro Loja"), "");
});

test("descrição prioriza detalhes da curadoria e gera fallback comercial quando vazio", () => {
  assert.equal(
    mapearDescricaoProduto({ detalhes: "10x de R$ 65,99 sem juros. Cupom CASA10 na Magazine Luiza." }),
    "10x de R$ 65,99 sem juros. Cupom CASA10 na Magazine Luiza."
  );
  const fallback = descricaoComercial({ loja: "Magazine Luiza", categoria: "Casa e Decoração" });
  assert.match(fallback, /loja oficial Magazine Luiza/);
  assert.match(fallback, /categoria Casa e Decoração/);
  assert.match(fallback, /disponibilidade e condições de entrega/);
  assert.equal(mapearDescricaoProduto({ anunciante: "Amazon", categoria: "Informática" }), descricaoComercial({ loja: "Amazon", categoria: "Informática" }));
});

test("unificação catálogo mantém descrição da curadoria e remove duplicatas por origem ou URL", () => {
  const products = deduplicarProdutosCatalogo([
    { id: "curada-1", origem_chave: "magalu:1", link_afiliado: "https://loja.example/p/1", detalhes: "10x sem juros e cupom." },
    { id: "awin-2", origem_chave: "magalu:1", link_afiliado: "https://loja.example/p/2", descricao: "Descrição do feed." },
    { id: "curada-3", origem_chave: "magalu:3", link_afiliado: "https://loja.example/p/1/", descricao: "Duplicado por URL." },
    { id: "produto-4", link_afiliado: "https://loja.example/p/4", descricao: "Produto distinto." }
  ]);
  assert.equal(products.length, 2);
  assert.equal(products[0].descricao, "10x sem juros e cupom.");
  assert.equal(products[1].id, "produto-4");
});

test("Ofertas lê ?loja= e atualiza a URL ao trocar a seleção", async () => {
  assert.equal(lerLojaDaUrl("?loja=Magazine+Luiza"), "Magazine Luiza");
  const next = urlComFiltroLoja("https://ofertasincriveis.deab.com.br/Ofertas?utm_source=whatsapp", "Magazine Luiza");
  const parsed = new URL(next);
  assert.equal(parsed.searchParams.get("loja"), "Magazine Luiza");
  assert.equal(parsed.searchParams.get("utm_source"), "whatsapp");
  const cleared = new URL(urlComFiltroLoja(next, ""));
  assert.equal(cleared.searchParams.has("loja"), false);

  const html = await readFile(new URL("../Ofertas.html", import.meta.url), "utf8");
  assert.match(html, /lerLojaDaUrl\(location\.search\)/);
  assert.match(html, /urlComFiltroLoja\(location\.href, storeSelect\.value\)/);
  assert.match(html, /id="copyStoreLink"/);
});

test("páginas de cupons e Top Ofertas compartilham somente no domínio e nas rotas canônicas", async () => {
  const coupons = await readFile(new URL("../Cupons.html", import.meta.url), "utf8");
  const top = await readFile(new URL("../top-ofertas.html", import.meta.url), "utf8");
  const urls = await readFile(new URL("../shared/product-url.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(coupons, /oi\\.deab\\.com\\.br/);
  assert.match(coupons, /ofertasincriveis\\.deab\\.com\\.br\\/p\\/cupom-/);
  assert.match(top, /window\\.buildShortShareUrl\\(product\\)/);
  assert.match(top, /Preço: \\*\\${formatted}\\*/);
  assert.doesNotMatch(urls, /oi\\.deab\\.com\\.br/);
});

test("catálogo e sincronizador Awin aplicam sanitização e mapeamento de detalhes", async () => {
  const catalog = await readFile(new URL("../catalogo.html", import.meta.url), "utf8");
  const sync = await readFile(new URL("../scripts/sync-awin.js", import.meta.url), "utf8");
  assert.match(catalog, /sanitizarNomeLoja/);
  assert.match(catalog, /item\.descricao\|\|item\.detalhes/);
  assert.match(sync, /require\('\.\.\/shared\/catalog-utils\.js'\)/);
  assert.match(sync, /const anunciante = sanitizarNomeLoja/);
});
