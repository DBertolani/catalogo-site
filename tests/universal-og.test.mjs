import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { __test, onRequest } from "../functions/p/[id].js";
import { buildShortShareUrl } from "../shared/product-url.mjs";

const png = (() => {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71], 0);
  bytes.set([0, 0, 1, 44], 16);
  bytes.set([0, 0, 1, 44], 20);
  return bytes;
})();
const imageResponse = (mime = "image/png") => new Response(png, { headers: { "Content-Type": mime } });

async function withFetch(mock, run) {
  const original = globalThis.fetch;
  globalThis.fetch = mock;
  try { await run(); } finally { globalThis.fetch = original; }
}

test("imagem de produto individual prevalece sobre logo e funciona em CDN Magalu e VTEX", async () => {
  await withFetch(async () => imageResponse(), async () => {
    const magalu = await __test.escolherImagemOpenGraph({
      nome: "Produto individual",
      lojaParceira: "Magazine Luiza",
      imagem: "https://a-static.mlcdn.com.br/produto/foto.jpg",
      imagem_url: "https://cdn.vtexassets.com/produto/foto.jpg",
      logo_url: "https://companieslogo.com/img/orig/MGLU3.SA.png"
    });
    assert.equal(magalu.url, "https://a-static.mlcdn.com.br/produto/foto.jpg");
    assert.equal(magalu.mime, "image/png");

    const vtex = await __test.escolherImagemOpenGraph({
      nome: "Produto de outra loja",
      lojaParceira: "Malwee",
      imagem_url: "https://loja.vtexassets.com/arquivos/produto.webp"
    });
    assert.equal(vtex.url, "https://loja.vtexassets.com/arquivos/produto.webp");
  });
});

test("vitrine, seleção e kit priorizam banner e foto Telegram válida", async () => {
  await withFetch(async () => imageResponse(), async () => {
    const selection = await __test.escolherImagemOpenGraph({
      nome: "Seleção Ofertas Selecionadas Magalu",
      lojaParceira: "Magazine Luiza",
      imagem_url: "https://cdn4.telesco.pe/file/post.jpg",
      banner_promocao_url: "https://cdn.shop.com/files/banner-selecao.webp",
      imagem: "https://a-static.mlcdn.com.br/produto/foto.jpg"
    });
    assert.equal(selection.url, "https://cdn.shop.com/files/banner-selecao.webp");

    const telegram = await __test.escolherImagemOpenGraph({
      nome: "Vitrine promocional da loja",
      lojaParceira: "Shopinfo",
      imagem_url: "https://cdn4.telesco.pe/file/vitrine.jpg"
    });
    assert.equal(telegram.url, "https://cdn4.telesco.pe/file/vitrine.jpg");

    const kit = await __test.escolherImagemOpenGraph({
      nome: "Kit Lente Espelho Nissan Kicks",
      lojaParceira: "Loja de Acessórios",
      imagem_url: "https://cdn.shop.com/files/kit.jpg",
      imagem_banner: "https://cdn.shop.com/files/banner-kit.jpg"
    });
    assert.equal(kit.url, "https://cdn.shop.com/files/banner-kit.jpg");
  });
});

test("fallback Magalu usa logo oficial completo e nunca o monograma MGLU3", async () => {
  await withFetch(async () => imageResponse(), async () => {
    const result = await __test.escolherImagemOpenGraph({
      nome: "Seleção Magalu",
      lojaParceira: "Magazine Luiza",
      logo_url: "https://companieslogo.com/img/orig/MGLU3.SA-1213db92.png"
    });
    assert.match(result.url, /logo_influ_magalu_original_vertical/);
    assert.doesNotMatch(result.url, /companieslogo\.com|MGLU3/);
  });
});

test("logo oficial cadastrado em afiliados.lojas_logos é usado antes do fallback DEAB", async () => {
  await withFetch(async input => {
    const url = new URL(input);
    if (url.pathname === "/rest/v1/lojas_logos") {
      assert.match(url.searchParams.get("or"), /anunciante_chave\.eq\.malwee/);
      assert.equal(url.searchParams.get("limit"), "5");
      return Response.json([{ anunciante_chave: "malwee", logo_url: "https://cdn.malwee.com.br/assets/logo-oficial.png" }]);
    }
    assert.equal(String(input), "https://cdn.malwee.com.br/assets/logo-oficial.png");
    return imageResponse();
  }, async () => {
    const result = await __test.escolherImagemOpenGraph(
      { nome: "Produto Malwee", lojaParceira: "Malwee" },
      { SUPABASE_URL: "https://supabase.example", SUPABASE_ANON_KEY: "anon-test" }
    );
    assert.equal(result.url, "https://cdn.malwee.com.br/assets/logo-oficial.png");
  });
});

test("último fallback é logo.png quando não há foto, banner ou logo de loja conhecido", async () => {
  await withFetch(async () => imageResponse(), async () => {
    const result = await __test.escolherImagemOpenGraph({ nome: "Produto desconhecido", lojaParceira: "Loja sem cadastro" });
    assert.equal(result.url, "https://ofertasincriveis.deab.com.br/logo.png");
    assert.equal(result.mime, "image/png");
  });
});

test("busca imagem Telegram na fila usando somente a origem ou ID exato do produto", async () => {
  await withFetch(async input => {
    const url = new URL(input);
    assert.equal(url.pathname, "/rest/v1/ofertas_fila");
    assert.equal(url.searchParams.get("origem_chave"), "eq.magalu:vitrine:selecionadas");
    assert.equal(url.searchParams.get("limit"), "5");
    return Response.json([{
      id: "fila-1", origem_chave: "magalu:vitrine:selecionadas",
      imagem_url: "https://cdn4.telesco.pe/file/vitrine.jpg",
      imagem_origem: "telegram_post"
    }]);
  }, async () => {
    const row = await __test.buscarImagemFila({
      id: "a7d49f34-cc3b-4d31-8dc2-056166f58cb9",
      origem_chave: "magalu:vitrine:selecionadas"
    }, { SUPABASE_URL: "https://supabase.example", SUPABASE_ANON_KEY: "anon-test" });
    assert.equal(row.imagem_url, "https://cdn4.telesco.pe/file/vitrine.jpg");
  });
});

test("validador não anuncia AVIF, deriva MIME real e rejeita redirect final HTTP", async () => {
  await withFetch(async (_url, init) => {
    assert.doesNotMatch(init.headers.Accept, /image\/avif/i);
    return imageResponse("image/png");
  }, async () => {
    const validated = await __test.validarImagemCompartilhavel("https://cdn.example.com/photo.jpg");
    assert.equal(validated.mime, "image/png");
    const html = __test.gerarHtmlProduto({
      id: "produto-teste", nome: "Produto teste", lojaParceira: "Loja Oficial",
      preco: 42.5, categoria: "Casa", descricao: "Produto com foto real.",
      linkAfiliado: "https://loja.example.com/produto"
    }, "https://ofertasincriveis.deab.com.br/p/produto-teste", "https://cdn.example.com/photo.jpg", validated.mime);
    assert.match(html, /og:image:type" content="image\/png"/);
  });

  await withFetch(async () => ({
    ok: true, status: 200, url: "http://insecure.example.com/final.png",
    headers: new Headers({ "Content-Type": "image/png" }),
    body: imageResponse().body
  }), async () => {
    assert.equal(await __test.validarImagemCompartilhavel("https://secure.example.com/redirect.png"), null);
  });
});

test("validador mantém limite mínimo de 200x200 e bloqueia SVG/ICO", async () => {
  const tiny = new Uint8Array(24);
  tiny.set([137, 80, 78, 71], 0);
  tiny.set([0, 0, 0, 199], 16);
  tiny.set([0, 0, 0, 200], 20);
  await withFetch(async () => new Response(tiny, { headers: { "Content-Type": "image/png" } }), async () => {
    assert.equal(await __test.validarImagemCompartilhavel("https://cdn.example/tiny.png"), null);
  });
  assert.equal(await __test.validarImagemCompartilhavel("https://cdn.example/logo.svg"), null);
  assert.equal(await __test.validarImagemCompartilhavel("https://cdn.example/favicon.ico"), null);
});

test("assinatura DEAB aparece em todos os metadados e no card visível sem categoria genérica", () => {
  const html = __test.gerarHtmlProduto({
    id: "produto-sem-preco", nome: "Produto | DEAB Ofertas Incríveis",
    lojaParceira: "Loja Oficial", preco: 0, categoria: "produtos",
    descricao: "Resumo comercial do produto.", linkAfiliado: "https://loja.example.com/produto"
  }, "https://ofertasincriveis.deab.com.br/p/produto-sem-preco", "https://ofertasincriveis.deab.com.br/logo.png", "image/png");
  assert.match(html, /og:site_name" content="DEAB Ofertas Incríveis"/);
  assert.match(html, /og:title" content="Produto — Consulte na loja \| DEAB Ofertas Incríveis"/);
  assert.match(html, /twitter:title" content="Produto — Consulte na loja \| DEAB Ofertas Incríveis"/);
  const expectedOgDescription = "Indicação DEAB Ofertas Incríveis • Loja oficial Loja Oficial. Confira preço, estoque e entrega no site parceiro.";
  assert.equal(html.match(/og:description" content="([^"]+)"/)?.[1], expectedOgDescription);
  assert.equal(html.match(/twitter:description" content="([^"]+)"/)?.[1], expectedOgDescription);
  const ogDescription = html.match(/og:description" content="([^"]+)"/)?.[1] || "";
  assert.ok(ogDescription);
  assert.doesNotMatch(ogDescription, /•\s*$/);
  assert.doesNotMatch(html, /categoria produtos/i);
  const htmlComCategoria = __test.gerarHtmlProduto({
    id: "produto-com-categoria", nome: "Produto de teste", lojaParceira: "Loja Oficial",
    preco: 0, categoria: "Eletrônicos", descricao: "Resumo comercial.",
    linkAfiliado: "https://loja.example.com/produto"
  }, "https://ofertasincriveis.deab.com.br/p/produto-com-categoria", "https://ofertasincriveis.deab.com.br/logo.png", "image/png");
  assert.equal(htmlComCategoria.match(/og:description" content="([^"]+)"/)?.[1], "Indicação DEAB Ofertas Incríveis • Loja oficial Loja Oficial (Eletrônicos). Confira preço, estoque e entrega no site parceiro.");
  assert.doesNotMatch(html, /•\s*(?:&quot;|")/);
  assert.match(html, /Indicação DEAB Ofertas Incríveis<\/div>/);
  assert.match(html, /oi\.deab\.com\.br(?:\/|%2F)p(?:\/|%2F)/);
  assert.match(html, /Consulte na loja/);
});

test("título mantém preço antes do sufixo DEAB e não duplica assinatura", () => {
  const html = __test.gerarHtmlProduto({
    id: "produto-com-preco", nome: "Fone Bluetooth | DEAB Ofertas Incríveis",
    lojaParceira: "Shopinfo", preco: 99.9, categoria: "Eletrônicos",
    descricao: "Fone sem fio.", linkAfiliado: "https://shopinfo.com.br/fone"
  }, "https://ofertasincriveis.deab.com.br/p/produto-com-preco", "https://ofertasincriveis.deab.com.br/logo.png", "image/png");
  assert.match(html, /og:title" content="Fone Bluetooth — R\$\s99,90 \| DEAB Ofertas Incríveis"/);
  assert.equal((html.match(/DEAB Ofertas Incríveis/g) || []).length >= 5, true);
  assert.doesNotMatch(html, /DEAB Ofertas Incríveis.*DEAB Ofertas Incríveis/);
});

test("buildShortShareUrl preserva codigo_publico e gera código curto universal para UUID de rede", () => {
  assert.equal(
    buildShortShareUrl({ id: "oferta-30320ec087", rede: "awin" }),
    "https://oi.deab.com.br/p/oferta-30320ec087"
  );
  assert.equal(
    buildShortShareUrl({ id: "a7d49f34-cc3b-4d31-8dc2-056166f58cb9", rede: "magalu" }),
    "https://oi.deab.com.br/p/oferta-ma7d49f34cc3b4d318dc2056166f58cb9"
  );
});

test("botões de compartilhar de produto usam o domínio curto e página de produto redireciona 301", async () => {
  const pages = ["Ofertas.html", "catalogo.html", "index.html", "top-ofertas.html"];
  for (const page of pages) {
    const source = await readFile(new URL("../" + page, import.meta.url), "utf8");
    assert.match(source, /buildShortShareUrl/ , page + " deve compartilhar URL curta");
  }
  const coupons = await readFile(new URL("../Cupons.html", import.meta.url), "utf8");
  assert.match(coupons, /https:\/\/oi\.deab\.com\.br\/p\/cupom-/);
  const phones = await readFile(new URL("../melhores-celulares.html", import.meta.url), "utf8");
  assert.doesNotMatch(phones, /shareProductButton|COMPARTILHAR/i);

  const response = await onRequest({
    params: { id: "oferta-1234567890" },
    env: { ASSETS: { fetch: async request => {
      if (new URL(request.url).pathname === "/data/awin-ofertas.json") return Response.json([{
        id: "oferta-1234567890", titulo: "Oferta de teste", rede: "awin",
        anunciante: "Loja parceira", preco_atual: 42.5,
        link_afiliado: "https://loja.example.com/produto"
      }]);
      return new Response("not found", { status: 404 });
    } } },
    request: new Request("https://oi.deab.com.br/p/oferta-1234567890")
  });
  assert.equal(response.status, 301);
  assert.equal(response.headers.get("Location"), "https://ofertasincriveis.deab.com.br/p/oferta-1234567890");
});
