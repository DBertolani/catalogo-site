import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../functions/Ofertas.js";

const template = `<!doctype html><html><head>
<title>Ofertas padrão</title>
<meta name="description" content="Descrição padrão">
<meta property="og:title" content="Ofertas padrão">
<meta property="og:description" content="Descrição OG padrão">
<meta property="og:image" content="https://ofertasincriveis.deab.com.br/logo.png">
<meta property="og:image:alt" content="Logo DEAB">
<meta property="og:url" content="https://ofertasincriveis.deab.com.br/Ofertas">
<meta name="twitter:title" content="Ofertas padrão">
<meta name="twitter:description" content="Twitter padrão">
<meta name="twitter:image" content="https://ofertasincriveis.deab.com.br/logo.png">
<link rel="canonical" href="https://ofertasincriveis.deab.com.br/Ofertas">
</head><body>Ofertas estáticas</body></html>`;

const png = new Uint8Array([137,80,78,71,13,10,26,10]);
async function withFetch(mock, run) {
  const original = globalThis.fetch;
  globalThis.fetch = mock;
  try { await run(); } finally { globalThis.fetch = original; }
}
function assetsSpy(calls) {
  return { async fetch(request) {
    calls.push(request.url);
    return new Response(template, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  } };
}

test("/Ofertas sem filtros preserva o HTML padrão e não chama a própria rota", async () => {
  const calls = [];
  const response = await onRequest({
    request: new Request("https://ofertasincriveis.deab.com.br/Ofertas"),
    env: { ASSETS: assetsSpy(calls) }
  });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), template);
  assert.deepEqual(calls, ["https://ofertasincriveis.deab.com.br/Ofertas.html"]);
});

test("/Ofertas?loja=Magalu e Magazine Luiza usam logo oficial completo e metadados canônicos", async () => {
  await withFetch(async () => new Response(png, { headers: { "Content-Type": "image/png" } }), async () => {
    for (const value of ["Magalu", "Magazine Luiza"]) {
      const calls = [];
      const response = await onRequest({
        request: new Request("https://ofertasincriveis.deab.com.br/Ofertas?loja=" + encodeURIComponent(value)),
        env: { ASSETS: assetsSpy(calls) }
      });
      const html = await response.text();
      assert.equal(response.status, 200);
      assert.match(html, /Ofertas Oficiais .* \| DEAB Ofertas Incríveis/);
      assert.match(html, /og:image" content="https:\/\/ofertasincriveis\.deab\.com\.br\/assets\/img\/logos-og\/magazine-luiza-og\.png\?v=1"/);
      assert.match(html, /og:image:alt/);
      assert.match(html, /og:url" content="https:\/\/ofertasincriveis\.deab\.com\.br\/Ofertas\?loja=/);
      assert.match(html, /twitter:description/);
      assert.match(html, /canonical" href="https:\/\/ofertasincriveis\.deab\.com\.br\/Ofertas\?loja=/);
      assert.match(calls[0], /Ofertas\.html$/);
    }
  });
});

test("/Ofertas?loja=Malwee usa logo DEAB quando não há logo oficial completo confiável", async () => {
  const response = await onRequest({
    request: new Request("https://ofertasincriveis.deab.com.br/Ofertas?loja=Malwee"),
    env: { ASSETS: assetsSpy([]) }
  });
  const html = await response.text();
  assert.match(html, /og:image" content="https:\/\/ofertasincriveis\.deab\.com\.br\/assets\/img\/logos-og\/malwee-og\.png\?v=1"/);
  assert.match(html, /Ofertas Oficiais Malwee/);
});

test("prévia filtrada usa logo oficial cadastrado em afiliados.lojas_logos", async () => {
  await withFetch(async input => {
    const url = new URL(input);
    if (url.pathname === "/rest/v1/lojas_logos") {
      assert.match(url.searchParams.get("or"), /anunciante_chave\.eq\.malwee/);
      return Response.json([{ anunciante_chave: "malwee", logo_url: "https://cdn.malwee.com.br/logo-full.png" }]);
    }
    assert.equal(String(input), "https://cdn.malwee.com.br/logo-full.png");
    return new Response(png, { headers: { "Content-Type": "image/png" } });
  }, async () => {
    const response = await onRequest({
      request: new Request("https://ofertasincriveis.deab.com.br/Ofertas?loja=Malwee"),
      env: {
        ASSETS: assetsSpy([]),
        SUPABASE_URL: "https://supabase.example",
        SUPABASE_ANON_KEY: "anon-test"
      }
    });
    const html = await response.text();
    assert.match(html, /og:image" content="https:\/\/ofertasincriveis\.deab\.com\.br\/assets\/img\/logos-og\/malwee-og\.png\?v=1"/);
  });
});

test("loja desconhecida usa o último fallback logo.png", async () => {
  const response = await onRequest({
    request: new Request("https://ofertasincriveis.deab.com.br/Ofertas?loja=Loja%20Desconhecida"),
    env: { ASSETS: assetsSpy([]) }
  });
  const html = await response.text();
  assert.match(html, /og:image" content="https:\/\/ofertasincriveis\.deab\.com\.br\/assets\/img\/logos-og\/malwee-og\.png\?v=1"/);
});

test("/Ofertas no domínio oi redireciona com 301 e preserva os filtros válidos", async () => {
  const calls = [];
  const response = await onRequest({
    request: new Request("https://oi.deab.com.br/Ofertas?loja=Malwee&marca=Feminina"),
    env: { ASSETS: assetsSpy(calls) }
  });
  assert.equal(response.status, 301);
  assert.equal(response.headers.get("Location"), "https://ofertasincriveis.deab.com.br/Ofertas?loja=Malwee&marca=Feminina");
  assert.equal(calls.length, 0);
});

test("query params são sanitizados contra XSS antes de compor os metadados", async () => {
  const response = await onRequest({
    request: new Request('https://ofertasincriveis.deab.com.br/Ofertas?loja=%22%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E'),
    env: { ASSETS: assetsSpy([]) }
  });
  const html = await response.text();
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/i);
  assert.match(html, /alert\(1\)/);
  assert.match(html, /&quot;|alert\(1\)/);
  assert.match(html, /canonical" href="https:\/\/ofertasincriveis\.deab\.com\.br\/Ofertas\?loja=/);
});
