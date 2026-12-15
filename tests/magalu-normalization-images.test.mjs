import test from "node:test";
import assert from "node:assert/strict";
import { detectarRede, anuncianteConsumidor, parseTelegramMessages } from "../admin/telegram-parser.mjs";
import { isMagaluProductCandidate } from "../functions/api/reprocess-magalu-images.js";
import { selecionarCanaisTelegram } from "../functions/api/sync-telegram-channels.js";
import { isMagaluOffer } from "../functions/_utils/affiliate-links.js";
import {
  extractMagaluImageFromHtml, extractTelegramWidgetImageFromHtml, extractSocialMetaImageFromHtml,
  resolveMagaluProductImage, saveOfferDrafts, fetchChannelPosts, syncPublishedOffer
} from "../functions/_utils/telegram.js";


test("reprocessamento inclui produtos da fila e ignora vitrines sem produto individual", () => {
  assert.equal(isMagaluProductCandidate({
    codigo_externo: "fgdc1f4a4g",
    url_afiliado: "https://www.magazinevoce.com.br/magazineadbertolani/p/fgdc1f4a4g/"
  }), true);
  assert.equal(isMagaluProductCandidate({
    codigo_externo: "short-123",
    url_afiliado: "https://oi.deab.com.br/short-123"
  }), true);
  assert.equal(isMagaluProductCandidate({
    codigo_externo: null,
    url_afiliado: "https://www.magazinevoce.com.br/magazineadbertolani/busca/123/"
  }), false);
  assert.equal(isMagaluProductCandidate({
    codigo_externo: null,
    url_afiliado: "https://www.magazinevoce.com.br/magazineadbertolani/"
  }), false);
});

test("normaliza domínios oficiais e links curtos da Magalu", () => {
  const links = [
    "https://www.magazinevoce.com.br/magazineadbertolani/p/123/",
    "https://www.magazineluiza.com.br/produto/p/123/",
    "https://divulgador.magalu.com/abc123",
    "https://maga.lu/abc123",
    "https://magalu.vc/abc123",
    "https://exemplo.com/produto?ref=magazineadbertolani"
  ];
  for (const link of links) {
    assert.equal(detectarRede(link), "magalu", link);
    assert.equal(isMagaluOffer(link), true, link);
    assert.equal(anuncianteConsumidor("outros", "Loja Parceira", link), "Magazine Luiza", link);
  }
  assert.equal(detectarRede("Oferta imperdível Magalu hoje"), "magalu");
  assert.equal(detectarRede("[Awin] Cafeteira com link magazinevoce.com.br"), "awin");
  assert.equal(anuncianteConsumidor("awin", "Loja parceira", "[Awin] Oferta Magalu"), "Magazine Luiza");
  assert.equal(anuncianteConsumidor("awin", "Anunciante genérico", "https://www.magazineluiza.com.br/produto"), "Magazine Luiza");
  assert.equal(isMagaluOffer("", "Texto com Magazine Luiza"), true);
});


test("parser ignora URL telesco.pe como destino e mantém o link final do produto", () => {
  const [draft] = parseTelegramMessages([
    "[Magalu]",
    "Produto de teste",
    "Por apenas R$ 99,90",
    "Código: item123",
    "https://telesco.pe/file/foto-temporaria.jpg",
    "https://www.magazinevoce.com.br/magazineadbertolani/p/item123/"
  ].join("\n"));
  assert.ok(draft);
  assert.equal(draft.url_original, "https://www.magazinevoce.com.br/magazineadbertolani/p/item123/");
  assert.equal(draft.url_afiliado, "https://www.magazinevoce.com.br/magazineadbertolani/p/item123/");
  assert.equal(draft.imagem_url, null);
});

test("extrai foto Telegram de tgme_widget_message_photo_wrap com aspas variadas e entidades HTML", () => {
  const html = `
    <a class="tgme_widget_message_photo_wrap" style="background-image:url('https://cdn1.telesco.pe/file/foto-telegram.jpg?x=1&amp;y=2')"></a>
    <a class=tgme_widget_message_photo_wrap style="background-image:url(https://cdn1.telesco.pe/file/foto-sem-aspas.webp)"></a>
  `;
  assert.equal(
    extractTelegramWidgetImageFromHtml(html),
    "https://cdn1.telesco.pe/file/foto-telegram.jpg?x=1&y=2"
  );
  assert.equal(
    extractTelegramWidgetImageFromHtml('<a class="tgme_widget_message_photo_wrap" style="background-image:url(&quot;https://cdn1.telesco.pe/file/foto-dupla.jpg&quot;)"></a>'),
    "https://cdn1.telesco.pe/file/foto-dupla.jpg"
  );
  assert.equal(
    extractSocialMetaImageFromHtml('<meta name="twitter:image" content="https://cdn.example.com/twitter.jpg">', "https://loja.example/p/1"),
    "https://cdn.example.com/twitter.jpg"
  );
});

test("extrai og:image permanente e rejeita telesco.pe em favor do mlcdn", () => {
  const html = `<html><head>
    <meta property="og:image" content="https://cdn1.telesco.pe/file/foto-temporaria.jpg">
    <meta property="og:image" content="https://a-static.mlcdn.com.br/800x800/produto/foto-oficial.jpg">
  </head></html>`;
  assert.equal(
    extractMagaluImageFromHtml(html, "https://www.magazinevoce.com.br/produto"),
    "https://a-static.mlcdn.com.br/800x800/produto/foto-oficial.jpg"
  );
  assert.equal(
    extractMagaluImageFromHtml('<meta property="og:image" content="https://telegram.org/file/photo.jpg">', "https://www.magazineluiza.com.br/p/1"),
    ""
  );
});



test("separa a execução por canal para respeitar o limite de subrequests do Worker", () => {
  const channels = [
    { username: "parceiromagaludivulgador" },
    { username: "ofertaslomadee" }
  ];
  assert.deepEqual(selecionarCanaisTelegram(channels, "ofertaslomadee"), [channels[1]]);
  assert.deepEqual(selecionarCanaisTelegram(channels), [channels[0]]);
});

test("diagnóstico de imagem informa bloqueio HTTP da página Magalu", async () => {
  const originalFetch = globalThis.fetch;
  const diagnostics = [];
  globalThis.fetch = async () => new Response("bloqueado", {
    status: 403, headers: { "Content-Type": "text/html" }
  });
  try {
    const image = await resolveMagaluProductImage(
      "https://www.magazinevoce.com.br/magazineadbertolani/p/123/",
      diagnostics
    );
    assert.equal(image, "");
    assert.match(diagnostics[0], /HTTP 403/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("coletor Telegram ignora cache antigo ao buscar postagens do dia", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    assert.equal(url.searchParams.has("_deab_nocache"), true);
    assert.equal(init.cache, "no-store");
    assert.match(init.headers["Cache-Control"], /no-cache/);
    return new Response("<html></html>", { headers: { "Content-Type": "text/html" } });
  };
  try {
    await fetchChannelPosts("canal_teste");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("segue redirecionamento Magalu até a página final e retorna og:image", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    calls.push({ url: url.toString(), init });
    if (url.hostname === "maga.lu") {
      return new Response(null, { status: 302, headers: { location: "https://www.magazinevoce.com.br/magazineadbertolani/p/123/" } });
    }
    return new Response('<meta property="og:image" content="https://a-static.mlcdn.com.br/900x900/p/foto.jpg">', {
      status: 200, headers: { "Content-Type": "text/html" }
    });
  };
  try {
    const image = await resolveMagaluProductImage("https://maga.lu/abc123");
    assert.equal(image, "https://a-static.mlcdn.com.br/900x900/p/foto.jpg");
    assert.equal(calls.length, 2);
    assert.equal(calls[0].init.redirect, "manual");
    assert.ok(calls[0].init.headers["User-Agent"].includes("Mozilla/5.0"));
    assert.equal(calls[1].url, "https://www.magazinevoce.com.br/magazineadbertolani/p/123/");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("mantém o link curto oi.deab.com.br e segue o destino somente para buscar a imagem", async () => {
  const originalFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    urls.push(url.toString());
    if (url.hostname === "oi.deab.com.br") {
      return new Response(null, { status: 302, headers: { location: "https://www.magazineluiza.com.br/produto/p/123/" } });
    }
    return new Response('<meta property="og:image" content="https://a-static.mlcdn.com.br/800x800/p/short-link.jpg">', {
      status: 200, headers: { "Content-Type": "text/html" }
    });
  };
  try {
    const shortLink = "https://oi.deab.com.br/oferta-dyson";
    const image = await resolveMagaluProductImage(shortLink);
    assert.equal(image, "https://a-static.mlcdn.com.br/800x800/p/short-link.jpg");
    assert.equal(urls[0], shortLink);
    assert.equal(urls[1], "https://www.magazineluiza.com.br/produto/p/123/");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("saveOfferDrafts não grava imagem temporária do Telegram e usa a imagem da página Magalu", async () => {
  const originalFetch = globalThis.fetch;
  let inserted;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === "www.magazinevoce.com.br") {
      return new Response('<meta property="og:image" content="https://a-static.mlcdn.com.br/800x800/p/produto.jpg">', {
        status: 200, headers: { "Content-Type": "text/html" }
      });
    }
    if (url.pathname.endsWith("/rest/v1/ofertas_fila")) {
      inserted = JSON.parse(init.body);
      return new Response(null, { status: 201 });
    }
    throw new Error("Requisição inesperada: " + url.toString());
  };
  try {
    await saveOfferDrafts([{
      rede: "magalu", tipo: "produto", anunciante: "Loja Parceira",
      titulo: "Produto Magalu", codigo_externo: "item-123",
      imagem_url: "https://cdn1.telesco.pe/file/telegram.jpg",
      imagem_origem: "telegram_post",
      url_afiliado: "https://www.magazinevoce.com.br/magazineadbertolani/p/123/"
    }], {
      auth: { baseUrl: "https://supabase.example", serviceKey: "service-role" },
      sourceLabel: "teste"
    });
    assert.equal(inserted.anunciante, "Magazine Luiza");
    assert.equal(inserted.imagem_url, "https://a-static.mlcdn.com.br/800x800/p/produto.jpg");
    assert.notEqual(new URL(inserted.imagem_url).hostname, "cdn1.telesco.pe");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("sincronização pública omite imagem inválida para não apagar foto já publicada", async () => {
  const originalFetch = globalThis.fetch;
  let insertedPayload;
  let updatedPayload;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/rest/v1/ofertas") && init.method === "POST") {
      insertedPayload = JSON.parse(init.body);
      return new Response('{"code":"23505","message":"duplicate key value violates unique constraint"}', { status: 409 });
    }
    if (url.pathname.endsWith("/rest/v1/ofertas") && (!init.method || init.method === "GET")) {
      return new Response(JSON.stringify([{ id: "public-1", origem_chave: "magalu:prod:789" }]), { status: 200 });
    }
    if (url.pathname.endsWith("/rest/v1/ofertas") && init.method === "PATCH") {
      updatedPayload = JSON.parse(init.body);
      return new Response(null, { status: 204 });
    }
    throw new Error("Requisição inesperada: " + url.toString());
  };
  try {
    await syncPublishedOffer({
      baseUrl: "https://supabase.example",
      serviceKey: "service-role"
    }, {
      rede: "magalu", anunciante: "Loja Parceira", titulo: "Produto já publicado",
      origem_chave: "magalu:prod:789", codigo_externo: "789",
      imagem_url: "https://cdn1.telesco.pe/file/foto-temporaria.jpg",
      url_afiliado: "https://www.magazinevoce.com.br/magazineadbertolani/p/789/"
    });
    assert.equal(insertedPayload.anunciante, "Magazine Luiza");
    assert.equal(Object.hasOwn(insertedPayload, "imagem_url"), false);
    assert.equal(Object.hasOwn(updatedPayload, "imagem_url"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("publicação aceita foto real do CDN Telegram apenas quando identificada como telegram_post", async () => {
  const originalFetch = globalThis.fetch;
  let payload;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/rest/v1/ofertas") && init.method === "POST") {
      payload = JSON.parse(init.body);
      return new Response(null, { status: 201 });
    }
    throw new Error("Requisição inesperada: " + url.toString());
  };
  try {
    await syncPublishedOffer({
      baseUrl: "https://supabase.example", serviceKey: "service-role"
    }, {
      rede: "lomadee", anunciante: "Malwee", titulo: "Malwee Outlet",
      imagem_url: "https://cdn1.telesco.pe/file/malwee.jpg",
      imagem_origem: "telegram_post",
      url_afiliado: "https://lmdee.link/oferta-malwee"
    });
    assert.equal(payload.imagem_url, "https://cdn1.telesco.pe/file/malwee.jpg");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("renovação de rascunho preserva imagem permanente existente se nova coleta falhar", async () => {
  const originalFetch = globalThis.fetch;
  let patch;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === "www.magazinevoce.com.br") return new Response("indisponível", { status: 503 });
    if (url.pathname.endsWith("/rest/v1/ofertas_fila")) {
      assert.equal(init.method, "PATCH");
      patch = JSON.parse(init.body);
      return new Response(null, { status: 204 });
    }
    throw new Error("Requisição inesperada: " + url.toString());
  };
  try {
    const identity = "magalu:prod:item-456";
    await saveOfferDrafts([{
      rede: "magalu", tipo: "produto", anunciante: "Magazine Luiza",
      titulo: "Produto já cadastrado", codigo_externo: "item-456",
      origem_chave: identity, imagem_url: "https://cdn.telesco.pe/file/temporaria.jpg",
      imagem_origem: "telegram_post",
      url_afiliado: "https://www.magazinevoce.com.br/magazineadbertolani/p/456/"
    }], {
      auth: { baseUrl: "https://supabase.example", serviceKey: "service-role" },
      recentIdentities: {
        byHash: new Map(),
        byOrigin: new Map([[identity, {
          id: "queue-1", status: "aprovada", origem_chave: identity,
          imagem_url: "https://a-static.mlcdn.com.br/800x800/p/imagem-antiga.jpg"
        }]])
      }
    });
    assert.equal(patch.imagem_url, "https://a-static.mlcdn.com.br/800x800/p/imagem-antiga.jpg");
    assert.equal(patch.status, "aprovada");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
