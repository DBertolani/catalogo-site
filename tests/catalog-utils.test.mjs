import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  sanitizarNomeLoja, normalizarChaveLoja, descricaoComercial, mapearDescricaoProduto, parsearPreco, obterPrecoValido,
  isVitrineOuCupomCategoria, isProdutoIndividual, imagemProdutoValida, imagemPrincipalProduto, tituloPromocaoImagem, tituloBuscaImagemProduto, produtoPodeSerExibido, ofertaExpirada, textoValidadeOferta, ordenarOfertasVitrine, deduplicarProdutosCatalogo, lerLojaDaUrl, urlComFiltroLoja, logoFallbacksProduto
} = require("../shared/catalog-utils.js");

test("filtro Loja aceita nomes de anunciantes e descarta frases, minúsculas e nomes excessivos", () => {
  assert.equal(sanitizarNomeLoja("Magazine Luiza"), "Magazine Luiza");
  assert.equal(sanitizarNomeLoja("Amazon"), "Amazon");
  assert.equal(sanitizarNomeLoja("acabamento reforçado e apelo decorativo"), "");
  assert.equal(sanitizarNomeLoja("loja oficial magazine"), "");
  assert.equal(sanitizarNomeLoja("Loja Parceira"), "");
  assert.equal(sanitizarNomeLoja("Lomadee"), "");
  assert.equal(sanitizarNomeLoja("DEAB"), "");
  assert.equal(sanitizarNomeLoja("Nome de anunciante com texto longo demais para aparecer no filtro Loja"), "");
});

test("Magalu e Magazine Luiza compartilham uma chave canônica sem alterar o nome exibido", () => {
  assert.equal(sanitizarNomeLoja("Magalu"), "Magazine Luiza");
  assert.equal(sanitizarNomeLoja("Magazine Luiza"), "Magazine Luiza");
  assert.equal(normalizarChaveLoja("Magalu"), "magazineluiza");
  assert.equal(normalizarChaveLoja("Magazine Luiza"), "magazineluiza");
  assert.equal(normalizarChaveLoja("MagazineLuiza"), "magazineluiza");
  assert.equal(normalizarChaveLoja("Magazine Luiza Oficial"), "magazineluiza");
  assert.equal(normalizarChaveLoja("Amazon"), "amazon");
  assert.equal(normalizarChaveLoja("Malwee"), "malwee");
  assert.equal(normalizarChaveLoja("Xiaomi BR"), "xiaomibr");
  assert.equal(normalizarChaveLoja("Camisaria Colombo"), "camisariacolombo");
  assert.equal(normalizarChaveLoja("Mobly"), "mobly");
  assert.equal(normalizarChaveLoja("Moto BR"), "motobr");
  assert.notEqual(normalizarChaveLoja("Magazine Luiza"), normalizarChaveLoja("Mercado Livre"));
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

test("cards rejeitam favicons e imagens explicitamente menores que 180 px", () => {
  assert.equal(imagemProdutoValida("https://www.google.com/s2/favicons?sz=256&domain=stanley1913.com.br"), false);
  assert.equal(imagemProdutoValida("https://loja.example/imagens/32x32/produto.jpg"), false);
  assert.equal(imagemProdutoValida("https://loja.example/image.jpg?width=128"), false);
  assert.equal(imagemProdutoValida("https://cdn.example.com/logo.svg"), false);
  assert.equal(imagemProdutoValida("https://cdn.example.com/produto-800x800.webp"), true);
  assert.equal(imagemProdutoValida("/logo.png"), false);
  assert.equal(imagemPrincipalProduto({ imagem_url: "/logo.png" }), "");
  assert.equal(imagemPrincipalProduto({ imagem_url: "https://ofertasincriveis.deab.com.br/logo.png" }), "");
  assert.equal(imagemPrincipalProduto({ imagem_url: "https://cdn.example.com/produto.webp", imagem_origem: "produto" }), "https://cdn.example.com/produto.webp");
  assert.equal(imagemPrincipalProduto({ imagem_url: "https://cdn.example.com/marca.png", imagem_origem: "logo_anunciante" }), "");
});

test("páginas de catálogo validam imagem principal e logo antes de renderizar cards", async () => {
  const ofertas = await readFile(new URL("../Ofertas.html", import.meta.url), "utf8");
  const catalogo = await readFile(new URL("../catalogo.html", import.meta.url), "utf8");
  const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(ofertas, /imagemPrincipalProduto/);
  assert.match(catalogo, /imagemPrincipalProduto/);
  assert.match(index, /imagemProdutoValida/);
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

test("páginas de cupons e Top Ofertas compartilham no domínio curto oi.deab.com.br", async () => {
  const coupons = await readFile(new URL("../Cupons.html", import.meta.url), "utf8");
  const top = await readFile(new URL("../top-ofertas.html", import.meta.url), "utf8");
  const urls = await readFile(new URL("../shared/product-url.mjs", import.meta.url), "utf8");
  assert.ok(coupons.includes("https://oi.deab.com.br/p/cupom-"));
  assert.ok(!coupons.includes("https://ofertasincriveis.deab.com.br/p/cupom-"));
  assert.match(top, /window\.buildShortShareUrl\(product\)/);
  assert.match(top, /Preço: \*\$\{formatted\}\*/);
  assert.ok(top.includes("style:'currency',currency:'BRL'"));
  assert.ok(urls.includes('const SHARE_BASE = "https://oi.deab.com.br"'));
  assert.ok(urls.includes('const BASE = "https://ofertasincriveis.deab.com.br"'));
});
test("painel administrativo carrega o helper de links curtos compartilhados", async () => {
  const admin = await readFile(new URL("../admin.html", import.meta.url), "utf8");
  assert.ok(admin.includes('<script type="module" src="/shared/product-url.mjs"></script>'));
  assert.ok(admin.includes('<script type="module" src="/admin/admin.js"></script>'));
});

test("catálogo e sincronizador Awin aplicam sanitização e mapeamento de detalhes", async () => {
  const catalog = await readFile(new URL("../catalogo.html", import.meta.url), "utf8");
  const sync = await readFile(new URL("../scripts/sync-awin.js", import.meta.url), "utf8");
  assert.match(catalog, /sanitizarNomeLoja/);
  assert.match(catalog, /item\.descricao\|\|item\.detalhes/);
  assert.match(sync, /require\('\.\.\/shared\/catalog-utils\.js'\)/);
  assert.match(sync, /const anunciante = sanitizarNomeLoja/);
});

test("preço válido aceita preco, price e search_price e bloqueia produto individual sem preço", () => {
  assert.equal(parsearPreco("R$ 1.299,90"), 1299.9);
  assert.equal(obterPrecoValido({ preco_atual: 0, preco: "R$ 89,90" }), 89.9);
  assert.equal(obterPrecoValido({ price: "149.90" }), 149.9);
  assert.equal(obterPrecoValido({ search_price: "R$ 2.499,00" }), 2499);
  assert.equal(produtoPodeSerExibido({ titulo: "Monitor KABUM", preco_atual: 0, link_afiliado: "https://loja.example/produto/1" }), false);
  assert.equal(produtoPodeSerExibido({ titulo: "Monitor KABUM", preco_atual: null, price: 0 }), false);
});

test("somente vitrines e cupons de categoria podem ser exibidos sem preço", () => {
  const vitrine = { titulo: "Play no Natal", preco_atual: 0, badge: "Vitrine promocional", link_afiliado: "https://www.awin1.com/cread.php?ued=https%3A%2F%2Fwww.kabum.com.br%2Fofertas%2Fnatalkabum" };
  const cupom = { titulo: "Cupom Magalu", preco_atual: 0, badge: "Cupom de categoria" };
  const produto = { titulo: "SSD individual", preco_atual: 0, link_afiliado: "https://www.kabum.com.br/produto/123" };
  assert.equal(isVitrineOuCupomCategoria(vitrine), true);
  assert.equal(isVitrineOuCupomCategoria(cupom), true);
  assert.equal(produtoPodeSerExibido(vitrine), true);
  assert.equal(produtoPodeSerExibido(cupom), true);
  assert.equal(produtoPodeSerExibido(produto), false);
  assert.equal(isVitrineOuCupomCategoria({ ...produto, badge: "" }), false);
});

test("catálogo público aceita somente produtos individuais com preço e exclui vitrines", async () => {
  assert.equal(isProdutoIndividual({ titulo: "Camisa Malwee", preco_atual: 0, badge: "Vitrine promocional" }), false);
  assert.equal(isProdutoIndividual({ titulo: "Outlet Malwee", preco_atual: 129.9, badge: "Vitrine promocional" }), false);
  assert.equal(isProdutoIndividual({ titulo: "Camiseta Malwee", preco_atual: 89.9, badge: null }), true);
  const html = await readFile(new URL("../catalogo.html", import.meta.url), "utf8");
  assert.match(html, /catalogUtils\.isProdutoIndividual\(item\)/);
  assert.match(html, /catalogUtils\.isProdutoIndividual\(item\)/);
});

test("Ofertas mescla ofertas publicadas, curadoria Supabase e campanhas da planilha", async () => {
  const html = await readFile(new URL("../Ofertas.html", import.meta.url), "utf8");
  assert.match(html, /fetch\('\/api\/ofertas-curadas'/);
  assert.match(html, /fetch\('\/data\/awin-ofertas\.json'/);
  assert.match(html, /fetch\('\/api\/produtos-v2'/);
  assert.match(html, /ofertasPublicadas\.map\(item => mapearOfertaV2\(item\)\)/);
  assert.match(html, /catalogUtils\.produtoPodeSerExibido\(item\)/);
  assert.match(html, /item\.permiteSemPreco\s*\?\s*["']Consulte o preço na loja["']/);
});

test("Stanley BR usa logo oficial em alta resolução após config_redes e antes do logo DEAB", () => {
  const configured = "https://cdn.example.com/stanley-configured.png";
  const configuredFallbacks = logoFallbacksProduto({ anunciante: "Stanley BR", logo_url: configured, link_afiliado: "https://www.stanley1913.com.br/produto" });
  assert.equal(configuredFallbacks[0], configured);
  const fallbacks = logoFallbacksProduto({ anunciante: "Stanley BR", link_afiliado: "https://www.stanley1913.com.br/produto" });
  assert.equal(fallbacks[0], "https://www.stanley1913.com/cdn/shop/files/Stanley_Horizontal_x320_b3ec2ef4-fa76-454a-b900-c4055137902d.webp?height=628&pad_color=fff&v=1706751331&width=1200");
  assert.equal(fallbacks.at(-1), "https://ofertasincriveis.deab.com.br/logo.png");
  assert.equal(fallbacks.some(url => url.includes("gstatic.com/faviconV2")), false);
});

test("Stanley BR prioriza logo raster WebP e ignora logo SVG cadastrado", () => {
  const configuredSvg = logoFallbacksProduto({ anunciante: "Stanley BR", logo_url: "https://cdn.example.com/stanley.svg", link_afiliado: "https://www.stanley1913.com.br/produto" });
  assert.equal(configuredSvg[0], "https://www.stanley1913.com/cdn/shop/files/Stanley_Horizontal_x320_b3ec2ef4-fa76-454a-b900-c4055137902d.webp?height=628&pad_color=fff&v=1706751331&width=1200");
  assert.equal(configuredSvg.at(-1), "https://ofertasincriveis.deab.com.br/logo.png");
  const configuredPng = logoFallbacksProduto({ anunciante: "Stanley BR", logo_url: "https://cdn.example.com/stanley.png", link_afiliado: "https://www.stanley1913.com.br/produto" });
  assert.equal(configuredPng[0], "https://cdn.example.com/stanley.png");
});

test("logos de fallback identificam lojas e títulos de promoção têm prioridade na busca", () => {
  const logos = logoFallbacksProduto({ anunciante: "Kappesberg" });
  assert.ok(logos[0].includes("kappesberg.vtexassets.com"));
  assert.ok(logoFallbacksProduto({ anunciante: "Mobly" })[0].includes("mobly-logo.png"));
  assert.ok(logoFallbacksProduto({ anunciante: "Gazin" })[0].includes("cdn.lomadee.com.br"));
  assert.ok(logoFallbacksProduto({ anunciante: "Britânia" })[0].includes("britania-logo.png"));
  assert.ok(logoFallbacksProduto({ anunciante: "Xiaomi" })[0].includes("upload.wikimedia.org"));
  assert.equal(tituloPromocaoImagem({ titulo_promocao: "Semana Xiaomi", titulo: "Redmi Note 15" }), "Semana Xiaomi");
  assert.equal(tituloBuscaImagemProduto({ titulo_promocao: "Semana Xiaomi", titulo: "Redmi Note 15" }), "Semana Xiaomi");
  assert.equal(tituloBuscaImagemProduto({ titulo: "Redmi Note 15", categoria: "Celulares" }), "Redmi Note 15");
  assert.equal(tituloBuscaImagemProduto({ categoria: "Eletrodomésticos" }), "Eletrodomésticos");
  assert.equal(require("../shared/catalog-utils.js").inferirMarca("Smartphone Redmi A3 128GB"), "Xiaomi");
  const storedBrandLogo = logoFallbacksProduto({ anunciante: "Gazin", imagem_url: "https://cdn.example.com/gazin.png", imagem_origem: "logo_anunciante" });
  assert.equal(storedBrandLogo[0], "https://cdn.example.com/gazin.png");
});

test("Magalu ignora monograma MGLU3 cadastrado e prioriza o logo oficial completo", () => {
  const monogram = "https://companieslogo.com/img/orig/MGLU3.SA-1213db92.png";
  const official = "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical_fundo_claro_b8389d7363.png?w=384&q=75";
  for (const field of ["logo_url", "logo_anunciante_url"]) {
    const fallbacks = logoFallbacksProduto({ anunciante: "Magazine Luiza", [field]: monogram });
    assert.equal(fallbacks[0], official);
    assert.equal(fallbacks.some(url => /companieslogo\.com|MGLU3/i.test(url)), false);
  }
});

test("Magalu mantém logo oficial completo cadastrado quando ele é válido", () => {
  const official = "https://cdn.magazineluiza.com.br/assets/logo-oficial-completo.png";
  const fallbacks = logoFallbacksProduto({
    anunciante: "Magalu",
    logo_url: official,
    link_afiliado: "https://www.magazineluiza.com.br/produto"
  });
  assert.equal(fallbacks[0], official);
});

test("validade civil, expiração operacional e texto usam America/Sao_Paulo", () => {
  const agora = Date.parse("2026-12-19T03:00:00.000Z");
  assert.equal(ofertaExpirada({ validade_ate: "2026-12-18" }, agora), true);
  assert.equal(ofertaExpirada({ validade_ate: "2026-12-19" }, agora), false);
  assert.equal(ofertaExpirada({ expira_em: "2026-12-19T02:59:59.000Z" }, agora), true);
  assert.equal(ofertaExpirada({ expira_em: "2026-12-19T03:00:01.000Z" }, agora), false);
  assert.equal(textoValidadeOferta({ validade_ate: "2026-12-18" }), "Válido até 18/12/2026");
  assert.equal(textoValidadeOferta({ expira_em: "2026-12-18T20:30:00.000Z" }), "Oferta até 18/12 às 17:30");
  assert.equal(textoValidadeOferta({}), "Oferta por tempo limitado");
});

test("Ofertas ordena fixadas, produtos com preço e vitrines não fixadas", () => {
  const itens = [
    { id: "vitrine", origemPromocional: true, preco_atual: 0 },
    { id: "produto", preco_atual: 10 },
    { id: "fixada-2", fixar_topo: true, ordem_manual: 20 },
    { id: "fixada-1", fixar_topo: true, ordem_manual: 1 },
    { id: "sem-preco", preco_atual: 0 }
  ];
  assert.deepEqual(ordenarOfertasVitrine(itens).map(item => item.id), ["fixada-1", "fixada-2", "produto", "vitrine", "sem-preco"]);
});

test("Ofertas exibe filtros visíveis, validade e aviso de preço", async () => {
  const html = await readFile(new URL("../Ofertas.html", import.meta.url), "utf8");
  assert.ok(html.includes('<label for="storeFilter">Loja</label>'));
  assert.ok(html.includes('<label for="brandFilter">Marca</label>'));
  assert.doesNotMatch(html, /Atualizado em/);
  assert.ok(html.includes("textoValidadeOferta"));
  assert.ok(html.includes("Preço e disponibilidade sujeitos a alteração"));
  assert.ok(html.includes("modalValidity"));
});
