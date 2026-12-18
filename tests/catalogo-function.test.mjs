import test from "node:test";
import assert from "node:assert/strict";
import { onRequest, __test } from "../functions/catalogo.js";

const template = `<!doctype html><html><head>
<title>Catálogo original | DEAB</title>
<meta name="description" content="Descrição original">
<meta property="og:title" content="Título original">
<meta property="og:description" content="Descrição OG original">
<meta property="og:image" content="https://ofertasincriveis.deab.com.br/logo.png">
<meta name="twitter:title" content="Título Twitter original">
<meta name="twitter:image" content="https://ofertasincriveis.deab.com.br/logo.png">
</head><body>Catálogo</body></html>`;

test("sem loja, marca ou categoria mantém o asset estático sem reescrever metadados", async () => {
  let requested;
  const response = await onRequest({
    request: new Request("https://ofertasincriveis.deab.com.br/catalogo"),
    env: { ASSETS: { fetch: async (request) => { requested = request.url; return new Response(template); } } }
  });
  assert.equal(requested, "https://ofertasincriveis.deab.com.br/catalogo");
  assert.equal(await response.text(), template);
});

test("filtro de loja reescreve as sete tags de metadados e mantém o corpo do template", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(new Uint8Array([137, 80, 78, 71]), {
    headers: { "Content-Type": "image/png" }
  });
  let response;
  try {
    response = await onRequest({
      request: new Request("https://ofertasincriveis.deab.com.br/catalogo?loja=Motorola+BR"),
      env: { ASSETS: { fetch: async (request) => {
        assert.equal(new URL(request.url).pathname, "/catalogo.html");
        return new Response(template, { headers: { "Content-Type": "text/html; charset=utf-8" } });
      } } }
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
  const html = await response.text();
  assert.match(html, /<title>Ofertas Oficiais Motorola BR \| DEAB Ofertas Incríveis<\/title>/);
  const expectedDescription = "Indicação DEAB Ofertas Incríveis • Ofertas e produtos da loja oficial Motorola BR com preços monitorados e compra direta no site parceiro.";
  assert.equal(html.match(/name="description" content="([^"]+)"/)?.[1], expectedDescription);
  assert.equal(html.match(/property="og:description" content="([^"]+)"/)?.[1], expectedDescription);
  assert.equal(html.match(/name="twitter:description" content="([^"]+)"/)?.[1], expectedDescription);
  assert.match(html, /property="og:title" content="Ofertas Oficiais Motorola BR/);
  assert.equal(html.match(/property="og:description" content="([^"]+)"/)?.[1], expectedDescription);
  assert.match(html, /property="og:image" content="https:\/\/ofertasincriveis\.deab\.com\.br\/assets\/img\/logos-og\/motorola-og\.png\?v=1"/);
  assert.doesNotMatch(html, /t3\.gstatic\.com\/faviconV2/);
  assert.match(html, /name="twitter:title" content="Ofertas Oficiais Motorola BR/);
  assert.match(html, /name="twitter:image" content="https:\/\/ofertasincriveis\.deab\.com\.br\/assets\/img\/logos-og\/motorola-og\.png\?v=1"/);
  assert.match(html, /<body>Catálogo<\/body>/);
});

test("filtro de marca e categoria geram títulos próprios e valores HTML escapados", async () => {
  const brand = await onRequest({
    request: new Request("https://ofertasincriveis.deab.com.br/catalogo?marca=Stanley+BR"),
    env: { ASSETS: { fetch: async () => new Response(template) } }
  });
  assert.match(await brand.text(), /Ofertas da Marca Stanley \| DEAB Ofertas Incríveis/);

  const category = await onRequest({
    request: new Request("https://ofertasincriveis.deab.com.br/catalogo?categoria=Casa+%26+Jardim"),
    env: { ASSETS: { fetch: async () => new Response(template) } }
  });
  const html = await category.text();
  assert.match(html, /Ofertas de Casa &amp; Jardim/);
  assert.doesNotMatch(html, /Ofertas de Casa & Jardim/);
});

test("logos rejeitam SVG e aceitam somente URLs HTTPS", () => {
  assert.equal(__test.validHttpsImage("https://cdn.example/logo.svg"), false);
  assert.equal(__test.validHttpsImage("http://cdn.example/logo.png"), false);
  assert.equal(__test.validHttpsImage("https://cdn.example/logo.png"), true);
  assert.equal(__test.rasterExtension("https://cdn.example/logo.webp?width=1200"), true);
  assert.equal(__test.rasterExtension("https://cdn.example/logo.svg"), false);
});

test("métodos diferentes de GET e HEAD são rejeitados", async () => {
  const response = await onRequest({
    request: new Request("https://ofertasincriveis.deab.com.br/catalogo?loja=Stanley", { method: "POST" }),
    env: { ASSETS: { fetch: async () => new Response(template) } }
  });
  assert.equal(response.status, 405);
});

test("logo raster da Camisaria Colombo e perfis Awin oficiais são usados nas prévias", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(new Uint8Array([137, 80, 78, 71]), {
    headers: { "Content-Type": "image/png" }
  });
  try {
    assert.equal(await __test.resolveLogo({}, "Camisaria Colombo"), "https://ofertasincriveis.deab.com.br/assets/img/logos-og/camisaria-colombo-og.png?v=1");
    assert.equal(await __test.resolveLogo({}, "Colombo"), "https://ofertasincriveis.deab.com.br/assets/img/logos-og/camisaria-colombo-og.png?v=1");
    assert.equal(await __test.resolveLogo({}, "Kabum BR"), "https://ofertasincriveis.deab.com.br/assets/img/logos-og/kabum-og.png?v=1");
    assert.equal(await __test.resolveLogo({}, "Motorola BR"), "https://ofertasincriveis.deab.com.br/assets/img/logos-og/motorola-og.png?v=1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("mapa ampliado resolve domínios oficiais das principais lojas e marcas", () => {
  assert.equal(__test.brandDomainFor("Motorola BR"), "motorola.com.br");
  assert.equal(__test.brandDomainFor("Carrefour BR"), "carrefour.com.br");
  assert.equal(__test.brandDomainFor("Beleza na Web BR"), "belezanaweb.com.br");
  assert.equal(__test.brandDomainFor("Magazine Luiza / Magalu"), "magazineluiza.com.br");
  assert.equal(__test.brandDomainFor("Camisaria Colombo"), "camisariacolombo.com.br");
  assert.equal(__test.brandDomainFor("Colombo"), "camisariacolombo.com.br");
  assert.equal(__test.brandDomainFor("Samsung BR"), "samsung.com");
  assert.equal(__test.brandDomainFor("Marca desconhecida"), "");
  const favicon = new URL(__test.faviconUrlFor("carrefour.com.br"));
  assert.equal(favicon.hostname, "t3.gstatic.com");
  assert.equal(favicon.searchParams.get("url"), "https://carrefour.com.br");
  assert.equal(favicon.searchParams.get("size"), "256");
  assert.equal(favicon.searchParams.get("type"), "FAVICON");
});
