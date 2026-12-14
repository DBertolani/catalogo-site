import test from "node:test";
import assert from "node:assert/strict";
import { buildShortShareUrl, gerarUrlProduto } from "../shared/product-url.mjs";
import { sanitizeConsumerDescription, onRequest } from "../functions/p/[id].js";
import { onRequestGet } from "../functions/api/ofertas-curadas.js";

test("oferta curada compartilha URL curta sem slug do título", () => {
  const url = buildShortShareUrl({
    id: "oferta-7e9af4325f",
    codigo_publico: "oferta-7e9af4325f",
    titulo: "Jogo de Ferramentas Manual Titanium 200 Peças",
    rede: "magalu"
  });
  assert.equal(url, "https://oi.deab.com.br/p/oferta-7e9af4325f");
});

test("todos os produtos geram rota curta oferta- no domínio canônico", () => {
  const produto = { id: "awin-123456789", rede: "awin", titulo: "Robô aspirador KABUM!" };
  const esperadoCurto = "https://oi.deab.com.br/p/oferta-123456789";
  const esperadoCanonico = "https://ofertasincriveis.deab.com.br/p/oferta-123456789";
  assert.equal(buildShortShareUrl(produto), esperadoCurto);
  assert.equal(gerarUrlProduto(produto), esperadoCanonico);
  assert.equal(buildShortShareUrl({ id: "cupom-abc123", tipo: "cupom" }), "https://oi.deab.com.br/p/cupom-abc123");
  assert.match(buildShortShareUrl(produto), /^https:\/\/oi\.deab\.com\.br\/p\//);
});

test("descrição remove instruções e chamadas de parceiro do Telegram", () => {
  const clean = sanitizeConsumerDescription(
    "Ferramenta com maleta e 200 peças. Clique no botão abaixo para receber o kit desta postagem com o SEU LINK pronto no chat! 👇"
  );
  assert.equal(clean, "Ferramenta com maleta e 200 peças.");
  assert.doesNotMatch(clean, /receber o kit|SEU LINK|chat|👇/i);
});

test("rota curta serve Open Graph limpo e link antigo com slug redireciona para a rota curta", async () => {
  const originalFetch = globalThis.fetch;
  const row = {
    codigo_publico: "oferta-7e9af4325f",
    rede: "magalu",
    anunciante: "Magazine Luiza",
    titulo: "Jogo de Ferramentas Manual Titanium 200 Peças",
    descricao: "Kit com 200 peças. Clique no botão abaixo para receber o kit desta postagem com o SEU LINK pronto no chat! 👇",
    cupom: "FERRAMENTA10",
    preco_atual: 62.69,
    preco_original: 99.90,
    validade_ate: "2026-12-31",
    url_destino: "https://www.magazinevoce.com.br/magazineadbertolani/p/238818200/",
    imagem_url: "https://cdn.example.com/ferramentas.jpg",
    ativo: true
  };
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/ofertas_curadas")) return Response.json([row]);
    if (url.pathname.endsWith("/config_redes")) return Response.json([]);
    throw new Error("Fetch inesperado: " + url.pathname);
  };
  const env = { SUPABASE_URL: "https://supabase.example", SUPABASE_ANON_KEY: "anon-test" };
  try {
    const shortResponse = await onRequest({
      params: { id: "oferta-7e9af4325f" },
      env,
      request: new Request("https://ofertasincriveis.deab.com.br/p/oferta-7e9af4325f")
    });
    assert.equal(shortResponse.status, 200);
    const html = await shortResponse.text();
    assert.match(html, /og:title/);
    assert.match(html, /og:description/);
    assert.match(html, /og:image/);
    const shareHref = html.match(/href="(https:\/\/wa\.me\/\?text=[^"]+)"/)?.[1] || "";
    assert.ok(shareHref, "link do WhatsApp deve existir");
    const shareMessage = decodeURIComponent(shareHref.split("text=")[1]).replace(/\u00a0/g, " ");
    assert.match(shareMessage, /por \*R\$ 62,69\*/);
    assert.match(shareMessage, /Cupom: \*FERRAMENTA10\*/);
    assert.match(shareMessage, /Link: https:\/\/oi\.deab\.com\.br\/p\/oferta-7e9af4325f/);
    assert.match(html, /canonical" href="https:\/\/ofertasincriveis\.deab\.com\.br\/p\/oferta-7e9af4325f"/);
    assert.doesNotMatch(html, /receber o kit desta postagem|SEU LINK pronto no chat|👇/i);

    const legacyResponse = await onRequest({
      params: { id: "jogo-de-ferramentas-manual-titanium-200-pecas-oferta-7e9af4325f" },
      env,
      request: new Request("https://ofertasincriveis.deab.com.br/p/jogo-de-ferramentas-manual-titanium-200-pecas-oferta-7e9af4325f")
    });
    assert.equal(legacyResponse.status, 301);
    assert.equal(legacyResponse.headers.get("Location"), "https://ofertasincriveis.deab.com.br/p/oferta-7e9af4325f");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rota curta de produto Awin resolve o índice estático e publica metadados sociais", async () => {
  const originalFetch = globalThis.fetch;
  const assets = {
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/data/indice-busca.json") {
        return Response.json([{ id: "awin-123456789", bloco: "bloco-01.json" }]);
      }
      if (url.pathname === "/data/blocos/bloco-01.json") {
        return Response.json([{
          id: "awin-123456789", rede: "awin", titulo: "Robô aspirador KABUM!",
          anunciante: "Magazine Luiza", categoria: "Eletrodomésticos",
          descricao: "", detalhes: "",
          preco_atual: 659, imagem_url: "https://cdn.example.com/robo.jpg",
          link_afiliado: "https://www.magazinevoce.com.br/p/robo"
        }]);
      }
      return new Response("not found", { status: 404 });
    }
  };
  globalThis.fetch = async () => Response.json([]);
  try {
    const response = await onRequest({
      params: { id: "oferta-123456789" },
      env: { ASSETS: assets, SUPABASE_URL: "https://supabase.example", SUPABASE_ANON_KEY: "anon-test" },
      request: new Request("https://ofertasincriveis.deab.com.br/p/oferta-123456789")
    });
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /og:title/);
    assert.match(html, /og:description/);
    assert.match(html, /og:image/);
    assert.match(html, /twitter:card/);
    assert.ok(html.includes('<link rel="canonical" href="https://ofertasincriveis.deab.com.br/p/oferta-123456789">'));
    assert.match(html, /oferta-123456789/);
    assert.match(html, /Oferta verificada na loja oficial Magazine Luiza/);
    assert.doesNotMatch(html, /O anunciante não forneceu uma descrição detalhada/);
    const aliasResponse = await onRequest({
      params: { id: "oferta-123456789" },
      env: { ASSETS: assets, SUPABASE_URL: "https://supabase.example", SUPABASE_ANON_KEY: "anon-test" },
      request: new Request("https://oi.deab.com.br/p/oferta-123456789?utm_source=whatsapp")
    });
    assert.equal(aliasResponse.status, 301);
    assert.equal(aliasResponse.headers.get("Location"), "https://ofertasincriveis.deab.com.br/p/oferta-123456789?utm_source=whatsapp");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("links Fastshop e Webcontinental compartilham domínio curto e preço em R$", async () => {
  const originalFetch = globalThis.fetch;
  const offers = [
    {
      codigo_publico: "oferta-dcc71400b5", rede: "awin", anunciante: "Fastshop BR",
      titulo: "PC Gamer Aquário Skill AMD Ryzen 7 5700x, RTX 5060 8GB, 32GB DDR4, SSD 1TB, Windows 11 Pro, Watercooler Apex Branco SW010",
      preco_atual: "10.121,11", url_destino: "https://www.fastshop.com.br/produto/gamer?aff=deab",
      imagem_url: "https://cdn.example.com/pc.jpg", ativo: true
    },
    {
      codigo_publico: "oferta-b3482073e1", rede: "awin", anunciante: "Webcontinental BR",
      titulo: "Ar Condicionado Split Elgin Eco Inverter III WiFi 9000 BTUs Quente e Frio 220V HJQC09C2WHCH - Melhor Preço do Brasil",
      preco_atual: "1.799,00", url_destino: "https://www.webcontinental.com.br/ar-condicionado?aff=deab",
      imagem_url: "https://cdn.example.com/ar.jpg", ativo: true
    }
  ];
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/ofertas_curadas")) {
      const id = url.searchParams.get("codigo_publico")?.replace("eq.", "");
      return Response.json(offers.filter((offer) => offer.codigo_publico === id));
    }
    if (url.pathname.endsWith("/config_redes")) return Response.json([]);
    throw new Error("Fetch inesperado: " + url.pathname);
  };
  try {
    for (const offer of offers) {
      const response = await onRequest({
        params: { id: offer.codigo_publico },
        env: { SUPABASE_URL: "https://supabase.example", SUPABASE_ANON_KEY: "anon-test" },
        request: new Request("https://ofertasincriveis.deab.com.br/p/" + offer.codigo_publico)
      });
      assert.equal(response.status, 200);
      const html = await response.text();
      const shareHref = html.match(/href="(https:\/\/wa\.me\/\?text=[^"]+)"/)?.[1] || "";
      assert.ok(shareHref, "link WhatsApp deve existir");
      const message = decodeURIComponent(shareHref.split("text=")[1]).replaceAll(String.fromCharCode(160), " ");
      assert.ok(message.includes("Olha que oferta!"));
      assert.ok(message.includes("*" + offer.titulo + "*"));
      assert.ok(message.includes("Preço: *R$ " + (offer.codigo_publico === "oferta-dcc71400b5" ? "10.121,11" : "1.799,00") + "*"));
      assert.ok(message.includes("Loja: _" + offer.anunciante + "_"));
      assert.ok(message.includes("Link: https://oi.deab.com.br/p/" + offer.codigo_publico));
      assert.ok(html.includes(offer.url_destino), "destino afiliado deve permanecer na página");
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("API pública elimina ofertas repetidas por origem_chave ou URL de destino", async () => {
  const originalFetch = globalThis.fetch;
  const rows = [
    { codigo_publico: "oferta-1111111111", origem_chave: "magalu:prod:1", url_destino: "https://loja.example/p/1/", ativo: true },
    { codigo_publico: "oferta-2222222222", origem_chave: "magalu:prod:1", url_destino: "https://loja.example/p/2/", ativo: true },
    { codigo_publico: "oferta-3333333333", origem_chave: "magalu:prod:3", url_destino: "https://loja.example/p/1", ativo: true },
    { codigo_publico: "oferta-4444444444", origem_chave: "magalu:prod:4", url_destino: "https://loja.example/p/4", ativo: true }
  ];
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/ofertas_curadas")) return Response.json(rows);
    if (url.pathname.endsWith("/config_redes")) return Response.json([]);
    throw new Error("Fetch inesperado: " + url.pathname);
  };
  try {
    const response = await onRequestGet({ env: { SUPABASE_URL: "https://supabase.example", SUPABASE_ANON_KEY: "anon-test" } });
    const result = await response.json();
    assert.equal(result.itens.length, 2);
    assert.deepEqual(result.itens.map((item) => item.codigo_publico), ["oferta-1111111111", "oferta-4444444444"]);
    assert.match(response.headers.get("Cache-Control"), /no-store/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
