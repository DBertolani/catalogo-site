const BASE_URL = "https://ofertasincriveis.deab.com.br";
const LOGO_DEAB = BASE_URL + "/logo.png";
const CONFIG_TIMEOUT_MS = 5000;
const IMAGE_TIMEOUT_MS = 5000;
const LOOKUP_TIMEOUT_MS = 6000;

const normalize = (value) => String(value ?? "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, " ")
  .trim();

const cleanName = (value) => String(value ?? "")
  .replace(/<[^>]*>/g, " ")
  .replace(/[<>]/g, "")
  .replace(/\s+/g, " ")
  .trim()
  .slice(0, 80);

const escapeHtml = (value) => String(value ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

const BRAND_DOMAINS = [
  [/\bshopinfo\b/, "shopinfo.com.br"],
  [/\bstanley\b/, "stanley1913.com"],
  [/\bmotorola\b/, "motorola.com.br"],
  [/\bcarrefour\b/, "carrefour.com.br"],
  [/\bbeleza na web\b|\bbelezanaweb\b/, "belezanaweb.com.br"],
  [/\bmagazine luiza\b|\bmagalu\b/, "magazineluiza.com.br"],
  [/\bxiaomi\b|\bredmi\b|\bpoco\b/, "mi.com"],
  [/\bsamsung\b/, "samsung.com"],
  [/\bamazon\b/, "amazon.com.br"],
  [/\bmercado livre\b|\bmercadolivre\b/, "mercadolivre.com.br"],
  [/\bshopee\b/, "shopee.com.br"],
  [/\bkabum\b/, "kabum.com.br"],
  [/\bnetshoes\b/, "netshoes.com.br"],
  [/\bcentauro\b/, "centauro.com.br"],
  [/\bnike\b/, "nike.com.br"],
  [/\badidas\b/, "adidas.com.br"],
  [/\bmalwee\b/, "malwee.com.br"],
  [/\belectrolux\b/, "electrolux.com.br"],
  [/\bbrastemp\b/, "brastemp.com.br"],
  [/\bconsul\b/, "consul.com.br"],
  [/\bphilips\b/, "philips.com.br"],
  [/\bmondial\b/, "mondial.com.br"],
  [/\barno\b/, "arno.com.br"],
  [/\bbritania\b/, "britania.com.br"],
  [/\bphilco\b/, "philco.com.br"],
  [/\bfast shop\b|\bfastshop\b/, "fastshop.com.br"],
  [/\bcasas bahia\b/, "casasbahia.com.br"],
  [/\bponto\b/, "ponto.com.br"],
  [/\bamericanas\b/, "americanas.com.br"],
  [/\bdafiti\b/, "dafiti.com.br"],
  [/\bnatura\b/, "natura.com.br"],
  [/\bboticario\b|\bo boticario\b/, "boticario.com.br"],
  [/\brenner\b/, "lojasrenner.com.br"],
  [/\briachuelo\b/, "riachuelo.com.br"],
  [/\bleroy merlin\b/, "leroymerlin.com.br"],
  [/\bmadeira madeira\b|\bmadeiramadeira\b/, "madeiramadeira.com.br"],
  [/\bmobly\b/, "mobly.com.br"],
  [/\bpetz\b/, "petz.com.br"],
  [/\bcobasi\b/, "cobasi.com.br"],
  [/\bhavan\b/, "havan.com.br"],
  [/\bdecathlon\b/, "decathlon.com.br"],
  [/\bhering\b/, "hering.com.br"],
  [/\blg\b/, "lg.com/br"], [/\bextra\b/, "extra.com.br"], [/\bc\s*&\s*a\b|\bcea\b/, "cea.com.br"],
  [/\bpuma\b/, "br.puma.com"], [/\bapple\b/, "apple.com/br"], [/\bsony\b/, "sony.com.br"],
  [/\bdell\b/, "dell.com/pt-br"], [/\blenovo\b/, "lenovo.com/br/pt"], [/\basus\b/, "asus.com/br"],
  [/\bacer\b/, "acer.com/br-pt"], [/\bhp\b/, "hp.com/br-pt"], [/\bjbl\b/, "jbl.com.br"],
  [/\boster\b/, "oster.com.br"], [/\btramontina\b/, "tramontina.com.br"], [/\bnespresso\b/, "nespresso.com/br"],
  [/\bdolce gusto\b/, "dolce-gusto.com.br"], [/\bepoca cosmeticos\b|\bepocacosmeticos\b/, "epocacosmeticos.com.br"],
  [/\bsephora\b/, "sephora.com.br"], [/\bpichau\b/, "pichau.com.br"], [/\bterabyte\b/, "terabyteshop.com.br"]
];

const DIRECT_LOGOS = [
  [/\bstanley\b/i, "https://www.stanley1913.com/cdn/shop/files/Stanley_Horizontal_x320_b3ec2ef4-fa76-454a-b900-c4055137902d.webp?height=628&pad_color=fff&v=1706751331&width=1200"],
  [/\bmagazine\s*luiza\b|\bmagalu\b/i, "https://companieslogo.com/img/orig/MGLU3.SA-1213db92.png?t=1720244492"]
];

const TRACKING_HOST = /(?:^|\.)(?:redir\.lomadee\.com|lomadee\.com|awin1?\.com|lmdee\.link|tidd\.ly|bit\.ly|amzn\.to|oi\.deab\.com\.br|t\.me|telegram\.me)$/i;

function brandDomainFor(value) {
  const needle = normalize(value);
  return BRAND_DOMAINS.find(([pattern]) => pattern.test(needle))?.[1] || "";
}

function faviconUrlFor(domain) {
  const host = String(domain || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
  if (!/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host) || host.includes("..")) return "";
  const endpoint = new URL("https://t3.gstatic.com/faviconV2");
  endpoint.searchParams.set("client", "SOCIAL");
  endpoint.searchParams.set("type", "FAVICON");
  endpoint.searchParams.set("fallback_opts", "TYPE,SIZE,URL");
  endpoint.searchParams.set("url", "https://" + host);
  endpoint.searchParams.set("size", "256");
  return endpoint.toString();
}

function rasterExtension(url) {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    return /\.(?:png|jpe?g|webp)$/.test(pathname);
  } catch {
    return false;
  }
}

function validHttpsImage(url) {
  try {
    const parsed = new URL(String(url || ""));
    return parsed.protocol === "https:" && !parsed.username && !parsed.password
      && !/\.svg(?:$|[?#])/i.test(parsed.href);
  } catch {
    return false;
  }
}

async function isRasterImage(url) {
  if (!validHttpsImage(url)) return false;
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "image/png,image/jpeg,image/webp", Range: "bytes=0-0" },
      redirect: "follow",
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS)
    });
    const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const finalUrl = response.url || url;
    const valid = response.ok && validHttpsImage(finalUrl)
      && ["image/png", "image/jpeg", "image/webp"].includes(type);
    try { await response.body?.cancel(); } catch { /* libera a conexão quando suportado */ }
    return valid;
  } catch {
    return false;
  }
}

function replaceHeadTag(html, pattern, replacement) {
  return pattern.test(html) ? html.replace(pattern, replacement) : html.replace(/<\/head>/i, replacement + "\n</head>");
}

function rewriteMetadata(html, metadata) {
  const title = escapeHtml(metadata.title);
  const description = escapeHtml(metadata.description);
  const image = escapeHtml(metadata.image);
  let output = html;
  output = replaceHeadTag(output, /<title\b[^>]*>[\s\S]*?<\/title>/i, "<title>" + title + "</title>");
  output = replaceHeadTag(output, /<meta\s+name=["']description["'][^>]*>/i, '<meta name="description" content="' + description + '">');
  output = replaceHeadTag(output, /<meta\s+property=["']og:title["'][^>]*>/i, '<meta property="og:title" content="' + title + '">');
  output = replaceHeadTag(output, /<meta\s+property=["']og:description["'][^>]*>/i, '<meta property="og:description" content="' + description + '">');
  output = replaceHeadTag(output, /<meta\s+property=["']og:image["'][^>]*>/i, '<meta property="og:image" content="' + image + '">');
  output = replaceHeadTag(output, /<meta\s+name=["']twitter:title["'][^>]*>/i, '<meta name="twitter:title" content="' + title + '">');
  output = replaceHeadTag(output, /<meta\s+name=["']twitter:image["'][^>]*>/i, '<meta name="twitter:image" content="' + image + '">');
  return output;
}

async function getConfiguredLogo(env, filterName) {
  const baseUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const apiKey = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || "").trim();
  if (!baseUrl || !apiKey) return "";

  try {
    const endpoint = new URL(baseUrl + "/rest/v1/config_redes");
    endpoint.searchParams.set("select", "rede,nome_exibicao,slug,logo_url");
    endpoint.searchParams.set("ativo", "eq.true");
    const response = await fetch(endpoint, {
      headers: {
        apikey: apiKey,
        Authorization: "Bearer " + apiKey,
        Accept: "application/json",
        "Accept-Profile": "afiliados"
      },
      signal: AbortSignal.timeout(CONFIG_TIMEOUT_MS)
    });
    if (!response.ok) return "";
    const rows = await response.json();
    if (!Array.isArray(rows)) return "";
    const needle = normalize(filterName);
    const aliases = {
      "magazine luiza": "magalu",
      "magalu": "magalu",
      "mercado livre": "mercadolivre",
      "mercadolivre": "mercadolivre",
      "awin brasil": "awin",
      "shopee afiliados": "shopee"
    };
    const expected = aliases[needle] || needle.replace(/\s+/g, "");
    const row = rows.find((item) => [item.rede, item.nome_exibicao, item.slug]
      .some((value) => normalize(value) === needle || normalize(value).replace(/\s+/g, "") === expected));
    const logo = String(row?.logo_url || "").trim();
    return await isRasterImage(logo) ? logo : "";
  } catch (error) {
    console.warn("Não foi possível consultar logo em config_redes:", error?.message || error);
    return "";
  }
}

function safePublicUrl(value) {
  try {
    const url = new URL(String(value || ""));
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (url.protocol !== "https:" || url.username || url.password || !host
      || host === "localhost" || host.endsWith(".local") || host === "::1"
      || host.startsWith("fc") || host.startsWith("fd")
      || /^(?:127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)
      || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return null;
    return url;
  } catch { return null; }
}

function domainFromCandidate(value, depth = 0) {
  if (depth > 3) return "";
  const url = safePublicUrl(value);
  if (!url) return "";
  for (const key of ["ued", "url", "target", "targetUrl", "destination", "destinationUrl", "redirect", "u"]) {
    const nested = url.searchParams.get(key);
    if (nested) {
      try {
        const domain = domainFromCandidate(nested, depth + 1);
        if (domain) return domain;
      } catch { /* segue para o domínio externo */ }
    }
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (TRACKING_HOST.test(host)) return "";
  return host;
}

async function resolveRedirectDomain(value) {
  let current = safePublicUrl(value);
  if (!current) return "";
  try {
    const followed = await fetch(current.toString(), {
      method: "GET",
      headers: { Accept: "text/html,application/xhtml+xml,*/*" },
      redirect: "follow",
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS)
    });
    const finalUrl = safePublicUrl(followed.url || "");
    const finalHost = finalUrl?.hostname.toLowerCase().replace(/^www\./, "") || "";
    try { await followed.body?.cancel(); } catch { /* libera a conexão */ }
    if (finalHost && !TRACKING_HOST.test(finalHost)) return finalHost;
  } catch { /* tenta seguir manualmente abaixo */ }
  for (let hop = 0; hop < 5; hop++) {
    const direct = domainFromCandidate(current.toString());
    if (direct) return direct;
    try {
      const response = await fetch(current.toString(), {
        method: "GET",
        headers: { Accept: "text/html,application/xhtml+xml,*/*", Range: "bytes=0-0" },
        redirect: "manual",
        signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS)
      });
      const location = response.headers.get("location");
      const status = response.status;
      try { await response.body?.cancel(); } catch { /* libera a conexão */ }
      if (![301, 302, 303, 307, 308].includes(status) || !location) return "";
      current = safePublicUrl(new URL(location, current).toString());
      if (!current) return "";
    } catch { return ""; }
  }
  return "";
}
function itemMatchesFilter(item, filterName, filterKey) {
  const needle = normalize(filterName);
  const values = filterKey === "marca"
    ? [item?.marca, item?.anunciante, item?.titulo]
    : filterKey === "q" ? [item?.titulo, item?.marca, item?.anunciante, item?.loja]
      : [item?.anunciante, item?.loja, item?.marca];
  return values.some((value) => {
    const candidate = normalize(value);
    return candidate && (candidate === needle || candidate.includes(needle) || needle.includes(candidate));
  });
}

async function findDomainInHighlights(env, origin, filterName, filterKey) {
  try {
    const assetUrl = new URL("/data/destaques.json", origin);
    const response = await env.ASSETS.fetch(new Request(assetUrl, { headers: { Accept: "application/json" } }));
    if (!response.ok) return "";
    const rows = await response.json();
    if (!Array.isArray(rows)) return "";
    const candidates = rows.filter((item) => itemMatchesFilter(item, filterName, filterKey));
    for (const item of candidates) {
      const domain = await resolveRedirectDomain(item.link_afiliado || item.url_afiliado || item.url_original || item.url_destino || "");
      if (domain) return domain;
    }
  } catch (error) {
    console.warn("Não foi possível consultar destaques para resolver domínio:", error?.message || error);
  }
  return "";
}

async function findDomainInSearchIndex(env, origin, filterName, filterKey) {
  try {
    const response = await env.ASSETS.fetch(new Request(new URL("/data/indice-busca.json", origin), { headers: { Accept: "application/json" } }));
    if (!response.ok) return "";
    const doc = await response.json(), fields = Array.isArray(doc?.campos) ? doc.campos : [], dict = doc?.dicionarios || {};
    const idx = Object.fromEntries(fields.map((field, index) => [field, index]));
    const rows = Array.isArray(doc?.itens) ? doc.itens : Array.isArray(doc) ? doc : [];
    const expanded = rows.map(row => Array.isArray(row) ? ({
      id: row[idx.id], titulo: row[idx.titulo], anunciante: dict.anunciantes?.[row[idx.anunciante]],
      categoria: dict.categorias?.[row[idx.categoria]], marca: row[idx.marca] >= 0 ? dict.marcas?.[row[idx.marca]] : "",
      bloco: dict.blocos?.[row[idx.bloco]]
    }) : row);
    for (const item of expanded.filter(row => itemMatchesFilter(row, filterName, filterKey)).slice(0, 10)) {
      if (!item.bloco || !item.id) continue;
      const blockResponse = await env.ASSETS.fetch(new Request(new URL("/data/blocos/" + item.bloco, origin), { headers: { Accept: "application/json" } }));
      if (!blockResponse.ok) continue;
      const products = await blockResponse.json();
      const product = Array.isArray(products) ? products.find(row => String(row.id) === String(item.id)) : null;
      const domain = await resolveRedirectDomain(product?.link_afiliado || product?.url_afiliado || product?.url_original || "");
      if (domain) return domain;
    }
  } catch (error) { console.warn("Falha ao consultar índice de busca para logo:", error?.message || error); }
  return "";
}

async function findDomainInOffers(env, filterName, filterKey) {
  const baseUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const apiKey = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || "").trim();
  if (!baseUrl || !apiKey) return "";
  const fields = filterKey === "marca" ? ["marca", "anunciante"] : ["anunciante", "marca"];
  for (const field of fields) {
    try {
      const endpoint = new URL(baseUrl + "/rest/v1/ofertas");
      endpoint.searchParams.set("select", "anunciante,marca,link_afiliado");
      endpoint.searchParams.set("ativo", "eq.true");
      endpoint.searchParams.set(field, "ilike.*" + filterName.replace(/[%_*(),]/g, " ") + "*");
      endpoint.searchParams.set("limit", "30");
      const response = await fetch(endpoint, {
        headers: {
          apikey: apiKey,
          Authorization: "Bearer " + apiKey,
          Accept: "application/json",
          "Accept-Profile": "afiliados"
        },
        signal: AbortSignal.timeout(CONFIG_TIMEOUT_MS)
      });
      if (!response.ok) continue;
      const rows = await response.json();
      if (!Array.isArray(rows)) continue;
      const matches = rows.filter((row) => itemMatchesFilter(row, filterName, filterKey));
      for (const row of matches) {
        const domain = await resolveRedirectDomain(row.link_afiliado || "");
        if (domain) return domain;
      }
    } catch (error) {
      console.warn("Não foi possível consultar ofertas para resolver domínio:", error?.message || error);
    }
  }
  return "";
}

async function resolveLogo(env, filterName, filterKey, origin) {
  const configured = await getConfiguredLogo(env, filterName);
  if (configured) return configured;

  const direct = DIRECT_LOGOS.find(([pattern]) => pattern.test(filterName))?.[1] || "";
  if (direct && await isRasterImage(direct)) return direct;

  const knownDomain = brandDomainFor(filterName);
  if (knownDomain) {
    const favicon = faviconUrlFor(knownDomain);
    if (favicon && await isRasterImage(favicon)) return favicon;
  }

  const catalogDomain = await findDomainInHighlights(env, origin, filterName, filterKey)
    || await findDomainInSearchIndex(env, origin, filterName, filterKey)
    || await findDomainInOffers(env, filterName, filterKey);
  if (catalogDomain) {
    const favicon = faviconUrlFor(catalogDomain);
    if (favicon && await isRasterImage(favicon)) return favicon;
  }
  return LOGO_DEAB;
}

function getFilter(url) {
  for (const key of ["loja", "marca", "categoria", "q"]) {
    const value = cleanName(url.searchParams.get(key));
    if (value) return { key, value };
  }
  return null;
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Método não permitido", {
      status: 405,
      headers: { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" }
    });
  }

  const filter = getFilter(url);
  if (!filter) {
    if (url.hostname.toLowerCase() === "oi.deab.com.br") return Response.redirect(new URL("/catalogo" + url.search, BASE_URL), 302);
    return env.ASSETS.fetch(request);
  }

  const templateUrl = new URL("/catalogo.html", url.origin);
  const templateRequest = new Request(templateUrl, { method: request.method, headers: request.headers });
  const asset = await env.ASSETS.fetch(templateRequest);
  if (!asset.ok) return asset;

  const name = filter.value;
  const title = filter.key === "marca"
    ? "Ofertas da Marca " + name + " | DEAB Ofertas Incríveis"
    : filter.key === "categoria"
      ? "Ofertas de " + name + " | DEAB Ofertas Incríveis"
      : filter.key === "q"
        ? "Resultados para " + name + " | DEAB Ofertas Incríveis"
        : "Ofertas Oficiais " + name + " | DEAB Ofertas Incríveis";
  const description = filter.key === "categoria"
    ? "Confira ofertas e produtos da categoria " + name + " com preços monitorados e descontos reais na DEAB Ofertas Incríveis."
    : filter.key === "q"
      ? "Encontre produtos e ofertas relacionados a " + name + " nas lojas parceiras oficiais da DEAB Ofertas Incríveis."
      : "Confira ofertas e produtos de " + name + " com preços monitorados e descontos reais. Encontre oportunidades nas lojas oficiais com a DEAB Ofertas Incríveis.";
  const image = await resolveLogo(env, name, filter.key, url.origin);
  let html = rewriteMetadata(await asset.text(), { title, description, image });
  if (url.hostname.toLowerCase() === "oi.deab.com.br") {
    const destination = new URL("/catalogo", BASE_URL);
    for (const [key, value] of url.searchParams) destination.searchParams.append(key, value);
    const redirect = '<meta http-equiv="refresh" content="0;url=' + escapeHtml(destination.toString()) + '"><script>location.replace(' + JSON.stringify(destination.toString()) + ');</script>';
    html = html.replace(/<head\b[^>]*>/i, match => match + redirect);
    html = html.replace(/<link\s+rel=["']canonical["'][^>]*>/i, '<link rel="canonical" href="' + escapeHtml(destination.toString()) + '">');
  }
  return new Response(request.method === "HEAD" ? null : html, {
    status: asset.status,
    headers: new Headers(asset.headers)
  });
}

export const __test = {
  cleanName,
  getFilter,
  rewriteMetadata,
  validHttpsImage,
  rasterExtension,
  brandDomainFor,
  faviconUrlFor,
  resolveLogo
};
