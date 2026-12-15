import test from "node:test";
import assert from "node:assert/strict";
import {
  findAwinAdvertiser, buildAwinLink, createLomadeeShortLink, cleanLomadeeDestination, resolveLomadeeDestination,
  resolveAwinTrackingUrl, syncAwinAdvertisers,
  isOfficialMercadoLivreAffiliate, tagMercadoLivreUrl, resolveMercadoLivreUrl
} from "../functions/_utils/affiliate-links.js";
import { parseTelegramMessages } from "../admin/telegram-parser.mjs";

test("converte URLs dos 92 anunciantes aprovados Awin e preserva destino codificado", () => {
  const advertisers = Array.from({ length: 92 }, (_, index) => ({
    advertiserId: 5000 + index,
    name: "Anunciante " + (index + 1),
    displayUrl: "loja" + (index + 1) + ".example.br"
  }));
  for (const advertiser of advertisers) {
    const destination = "https://www." + advertiser.displayUrl + "/produto?id=42&utm_source=telegram";
    const matched = findAwinAdvertiser(destination, advertisers);
    assert.equal(matched.advertiserId, advertiser.advertiserId);
    const link = new URL(buildAwinLink(destination, matched));
    assert.equal(link.origin, "https://www.awin1.com");
    assert.equal(link.pathname, "/cread.php");
    assert.equal(link.searchParams.get("awinmid"), String(advertiser.advertiserId));
    assert.equal(link.searchParams.get("awinaffid"), "750521");
    assert.equal(link.searchParams.get("clickref"), "site_ofertas");
    assert.equal(link.searchParams.get("ued"), destination);
  }
  assert.equal(findAwinAdvertiser("https://www.awin1.com/cread.php?awinmid=1", advertisers), null);
});

test("resolve tidd.ly/Awin e valida advertiser ID e domínio aprovado", async () => {
  const advertiser = {
    advertiser_id: 17772, name: "Brastemp BR", displayUrl: "brastemp.com.br",
    validDomains: [{ domain: "*.brastemp.com.br" }]
  };
  const calls = [];
  const resolved = await resolveAwinTrackingUrl("https://tidd.ly/oferta", async (input) => {
    calls.push(String(input));
    return new Response(null, {
      status: 302,
      headers: { location: "https://www.awin1.com/cread.php?awinmid=17772&awinaffid=old&ued=https%3A%2F%2Fwww.brastemp.com.br%2Fproduto" }
    });
  });
  assert.equal(calls.length, 1);
  assert.equal(resolved.advertiserId, "17772");
  assert.equal(resolved.url, "https://www.brastemp.com.br/produto");
  assert.equal(findAwinAdvertiser(resolved.url, [advertiser], resolved.advertiserId), advertiser);
  assert.equal(findAwinAdvertiser("https://www.brastemp.com.br/produto", []), null);
});

test("sincroniza somente programas joined do Publisher 750521 no Supabase", async () => {
  const calls = [];
  const advertisers = await syncAwinAdvertisers({
    baseUrl: "https://project.supabase.co", serviceKey: "service-role"
  }, { AWIN_TOKEN: "awin-secret" }, async (input, options = {}) => {
    const url = String(input);
    calls.push({ url, options });
    if (url.startsWith("https://api.awin.com/")) {
      return Response.json([{ id: 12345, name: "Loja Aprovada", displayUrl: "https://loja.example.br", validDomains: [{ domain: "loja.example.br" }] }]);
    }
    if (options.method === "PATCH") return new Response(null, { status: 204 });
    if (options.method === "POST") return new Response(null, { status: 201 });
    throw new Error("request inesperada");
  });
  assert.equal(calls[0].url, "https://api.awin.com/publishers/750521/programmes?relationship=joined");
  assert.equal(calls[0].options.headers.Authorization, "Bearer awin-secret");
  assert.equal(calls[1].options.method, "PATCH");
  assert.equal(calls[2].options.method, "POST");
  const saved = JSON.parse(calls[2].options.body);
  assert.equal(saved[0].advertiser_id, 12345);
  assert.equal(saved[0].publisher_id, 750521);
  assert.equal(saved[0].ativo, true);
  assert.equal(advertisers[0].advertiser_id, "12345");
});

test("gera link Lomadee e seleciona exclusivamente o canal Site configurado", async () => {
  let request;
  const result = await createLomadeeShortLink({
    url: "https://loja.example.br/produto",
    organizationId: "org-123",
    channelId: "691634bf-c8ec-4f3c-9c5b-4a8029d59603",
    apiKey: "secret-test",
    fetchImpl: async (input, options) => {
      request = { url: String(input), options };
      return Response.json([
        { id: "38370755-e4c4-451a-bcc6-b9e7455f1c98", shortUrls: ["https://lmdee.link/whats"] },
        { id: "691634bf-c8ec-4f3c-9c5b-4a8029d59603", shortUrls: ["https://lmdee.link/site"] }
      ]);
    }
  });
  assert.equal(request.url, "https://api.lomadee.com.br/affiliate/shortener/url");
  assert.equal(request.options.headers["x-api-key"], "secret-test");
  assert.deepEqual(JSON.parse(request.options.body), {
    organizationId: "org-123", type: "Custom", url: "https://loja.example.br/produto"
  });
  assert.equal(result.url, "https://lmdee.link/site");
  assert.equal(result.channelId, "691634bf-c8ec-4f3c-9c5b-4a8029d59603");
});

test("resolve links Lomadee, limpa parâmetros antigos e extrai loja e título da página final", async () => {
  const calls = [];
  const result = await resolveLomadeeDestination("https://lmdee.link/oferta?utm_source=telegram&lmdeeTracking=canal-antigo", async (input) => {
    calls.push(String(input));
    if (calls.length === 1) {
      return new Response(null, { status: 302, headers: { location: "https://www.amakhaparis.com.br/perfume?utm_campaign=antiga&lmdeeTracking=outro" } });
    }
    return new Response('<html><head><title>Perfume Amakha Paris | Loja oficial</title><meta property="og:site_name" content="Amakha Paris"></head></html>', {
      status: 200, headers: { "content-type": "text/html" }
    });
  });
  assert.equal(calls.length, 2);
  assert.equal(result.url, "https://www.amakhaparis.com.br/perfume");
  assert.equal(result.store, "Amakha Paris");
  assert.equal(result.title, "Perfume Amakha Paris");
  assert.equal(cleanLomadeeDestination("https://loja.example/prod?utm_source=x&lmdeeTracking=old&cor=azul"), "https://loja.example/prod?cor=azul");
});

test("Lomadee não inventa link quando API key está ausente", async () => {
  const result = await createLomadeeShortLink({
    url: "https://loja.example.br/p/1", organizationId: "org-1", apiKey: ""
  });
  assert.equal(result.skipped, true);
  assert.equal(result.url, "https://loja.example.br/p/1");
});

test("preserva meli.la e links sociais oficiais Mercado Livre com ref e matt_tool", () => {
  const short = "https://meli.la/abc123?ref=deab";
  const social = "https://www.mercadolivre.com.br/social/deabertolani?matt_tool=13296915&ref=abc123";
  assert.equal(isOfficialMercadoLivreAffiliate(short), true);
  assert.equal(tagMercadoLivreUrl(short).url, short);
  assert.equal(isOfficialMercadoLivreAffiliate(social), true);
  assert.equal(tagMercadoLivreUrl(social).url, social);
});

test("adiciona tag ML e remove parâmetros de rastreamento de terceiros em URL comum", () => {
  const original = "https://www.mercadolivre.com.br/p/MLB123?utm_source=telegram&gclid=abc&campaign=x";
  const result = tagMercadoLivreUrl(original);
  const url = new URL(result.url);
  assert.equal(result.tagged, true);
  assert.equal(url.pathname, "/p/MLB123");
  assert.equal(url.searchParams.get("matt_word"), "sitedeab");
  assert.equal(url.searchParams.get("matt_tool"), "13296915");
  assert.equal(url.searchParams.has("utm_source"), false);
  assert.equal(url.searchParams.has("gclid"), false);
});

test("desencurta bit.ly com redirects validados e extrai metadados da página final", async () => {
  const calls = [];
  const result = await resolveMercadoLivreUrl("https://bit.ly/oferta-ml", async (url, options) => {
    calls.push(String(url));
    if (calls.length === 1) return new Response(null, { status: 302, headers: { location: "https://www.mercadolivre.com.br/p/MLB123" } });
    return new Response('<html><head><meta property="og:title" content="Produto Mercado Livre"><meta property="og:image" content="https://http2.mlstatic.com/foto.jpg"><meta property="product:price:amount" content="199.90"></head></html>', { status: 200, headers: { "content-type": "text/html" } });
  });
  assert.equal(result.url, "https://www.mercadolivre.com.br/p/MLB123");
  assert.equal(result.title, "Produto Mercado Livre");
  assert.equal(result.image, "https://http2.mlstatic.com/foto.jpg");
  assert.equal(result.price, "199.90");
  assert.equal(calls.length, 2);
});

test("Mercado Livre separa múltiplos produtos e cupons e ignora enquetes/comunicados", () => {
  const products = parseTelegramMessages(`Afiliados e Criadores Mercado Livre Brasil
🔥 Fone Bluetooth
De R$ 199,90 por R$ 99,90 no Pix
https://mercadolivre.com.br/p/MLB111
🔥 Smart TV
De R$ 2.499,00 por R$ 1.899,00 no Pix
https://mercadolivre.com.br/p/MLB222`);
  assert.equal(products.length, 2);
  assert.deepEqual(products.map((item) => item.preco_atual), [99.9, 1899]);

  const coupons = parseTelegramMessages(`Afiliados e Criadores Mercado Livre Brasil
🎟️ MODA20 👉 20% OFF
Moda
https://meli.la/cupom1
🎟️ FRETE50 👉 R$ 50 OFF
Frete
https://meli.la/cupom2`);
  assert.equal(coupons.length, 2);
  assert.deepEqual(coupons.map((item) => item.cupom), ["MODA20", "FRETE50"]);

  assert.equal(parseTelegramMessages("[ Enquete : qual produto você prefere? ]").length, 0);
  assert.equal(parseTelegramMessages("Comunicado interno: calendário de pagamento dos afiliados. #publi").length, 0);
});
