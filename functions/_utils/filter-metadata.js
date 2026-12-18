import { storeLogoUrl } from "../../shared/store-logos.mjs";

const BASE_URL = "https://ofertasincriveis.deab.com.br";
const LOGO_DEAB = BASE_URL + "/logo.png";
const IMAGE_TIMEOUT_MS = 3500;

export const normalizeFilterText = value => String(value ?? "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function cleanFilterName(value) {
  return String(value ?? "").replace(/<[^>]*>/g, " ").replace(/[<>]/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}
export const escapeFilterHtml = value => String(value ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const BRAND_DOMAINS = [
  [/\bmagalu\b|\bmagazine luiza\b/, "magazineluiza.com.br"],
  [/\bmalwee\b/, "malwee.com.br"],
  [/\bbelezana\s?web\b|\bbeleza na web\b/, "belezanaweb.com.br"],
  [/\bxiaomi\b|\bmi brasil\b|\bredmi\b|\bpoco\b|\bdl comercio\b/, "mi.com"],
  [/\bshopinfo\b/, "shopinfo.com.br"],
  [/\bcamisaria colombo\b|\bcolombo\b/, "camisariacolombo.com.br"],
  [/\bgazin\b/, "gazin.com.br"],
  [/\bkappesberg\b/, "kappesberg.com"],
  [/\bstanley\b/, "stanley1913.com"],
  [/\bmercado livre\b|\bmercadolivre\b/, "mercadolivre.com.br"],
  [/\bamazon\b/, "amazon.com.br"],
  [/\bshopee\b/, "shopee.com.br"],
  [/\bawin\b/, "awin.com"],
  [/\blomadee\b/, "lomadee.com"],
  [/\bmotorola\b/, "motorola.com.br"],
  [/\bsamsung\b/, "samsung.com"],
  [/\bcarrefour\b/, "carrefour.com.br"],
  [/\bkabum\b/, "kabum.com.br"],
  [/\bfast ?shop\b|\bfastshop\b/, "fastshop.com.br"],
  [/\belectrolux\b/, "electrolux.com.br"],
  [/\bconsul\b/, "consul.com.br"],
  [/\bbrastemp\b/, "brastemp.com.br"],
  [/\bphilips\b/, "philips.com.br"],
  [/\bnetshoes\b/, "netshoes.com.br"],
  [/\bcentauro\b/, "centauro.com.br"],
  [/\bnatura\b/, "natura.com.br"],
  [/\bboticario\b/, "boticario.com.br"],
  [/\bcasas bahia\b/, "casasbahia.com.br"],
  [/\bmadeira madeira\b|\bmadeiramadeira\b/, "madeiramadeira.com.br"],
  [/\bmobly\b/, "mobly.com.br"],
  [/\bpetz\b/, "petz.com.br"],
  [/\bcobasi\b/, "cobasi.com.br"],
  [/\bhavan\b/, "havan.com.br"],
  [/\bdecathlon\b/, "decathlon.com.br"],
  [/\bhering\b/, "hering.com.br"],
  [/\bapple\b/, "apple.com"],
  [/\blg\b/, "lg.com"],
  [/\bdell\b/, "dell.com"],
  [/\blenovo\b/, "lenovo.com"],
  [/\basus\b/, "asus.com"],
  [/\bjbl\b/, "jbl.com.br"]
];

const DIRECT_LOGOS = {
  "magazineluiza.com.br": "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical_fundo_claro_b8389d7363.png?w=384&q=75",
  "stanley1913.com": "https://www.stanley1913.com/cdn/shop/files/Stanley_Horizontal_x320_b3ec2ef4-fa76-454a-b900-c4055137902d.webp?height=628&pad_color=fff&v=1706751331&width=1200",
  "kappesberg.com": "https://kappesberg.vtexassets.com/assets/vtex.file-manager-graphql/images/fd7a12cf-2a46-4690-9ed3-c9a2eb8d1ba3___6e6ebdc7efc1144ec128539950638d20.png",
  "mi.com": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ae/Xiaomi_logo_%282021-%29.svg/512px-Xiaomi_logo_%282021-%29.svg.png",
  "gazin.com.br": "https://cdn.lomadee.com.br/logos/bb109aaa-cf69-45ba-8d0f-c3feb6fe8997/logo",
  "mobly.com.br": "https://logodownload.org/wp-content/uploads/2020/02/mobly-logo.png",
  "britania.com.br": "https://logodownload.org/wp-content/uploads/2017/04/britania-logo.png",
  "camisariacolombo.com.br": "https://acdn-us.mitiendanube.com/stores/001/colombo/logo-camisaria-colombo.png",
  // Logos PNG de perfis oficiais dos anunciantes no Awin, já cadastrados no repositório.
  "kabum.com.br": "https://ui.awin.com/images/upload/merchant/profile/17729.png",
  "fastshop.com.br": "https://ui.awin.com/images/upload/merchant/profile/17590.png",
  "consul.com.br": "https://ui.awin.com/images/upload/merchant/profile/17639.png",
  "natura.com.br": "https://ui.awin.com/images/upload/merchant/profile/17658.png",
  "boticario.com.br": "https://ui.awin.com/images/upload/merchant/profile/17659.png",
  "carrefour.com.br": "https://ui.awin.com/images/upload/merchant/profile/17665.png",
  "dafiti.com.br": "https://ui.awin.com/images/upload/merchant/profile/17697.png",
  "webcontinental.com.br": "https://ui.awin.com/images/upload/merchant/profile/17743.png",
  "madeiramadeira.com.br": "https://ui.awin.com/images/upload/merchant/profile/17762.png",
  "brastemp.com.br": "https://ui.awin.com/images/upload/merchant/profile/17772.png",
  "centauro.com.br": "https://ui.awin.com/images/upload/merchant/profile/17806.png",
  "compracerta.com.br": "https://ui.awin.com/images/upload/merchant/profile/17824.png",
  "eudora.com.br": "https://ui.awin.com/images/upload/merchant/profile/17837.png",
  "electrolux.com.br": "https://ui.awin.com/images/upload/merchant/profile/17858.png",
  "sestini.com.br": "https://ui.awin.com/images/upload/merchant/profile/17910.png",
  "br-store.acer.com": "https://ui.awin.com/images/upload/merchant/profile/18878.png",
  "aliexpress.com": "https://ui.awin.com/images/upload/merchant/profile/18879.png",
  "dufrio.com.br": "https://ui.awin.com/images/upload/merchant/profile/23524.png",
  "avon.com.br": "https://ui.awin.com/images/upload/merchant/profile/23993.png",
  "motorola.com.br": "https://ui.awin.com/images/upload/merchant/profile/24534.png",
  "samsung.com": "https://ui.awin.com/images/upload/merchant/profile/25539.png",
  "belezanaweb.com.br": "https://ui.awin.com/images/upload/merchant/profile/29407.png",
  "lg.com": "https://ui.awin.com/images/upload/merchant/profile/33061.png",
  "adidas.com.br": "https://ui.awin.com/images/upload/merchant/profile/79926.png",
  "clovis.com.br": "https://ui.awin.com/images/upload/merchant/profile/107702.png"
};

const LOGO_ALIASES = {
  magalu: ["magalu", "magazine-luiza"],
  "magazine luiza": ["magazine-luiza", "magalu"],
  "xiaomi": ["xiaomi", "dl-comercio-e-industria-de-produtos-eletronicos-lt"],
  "xiaomi br": ["xiaomi", "dl-comercio-e-industria-de-produtos-eletronicos-lt"],
  "mi brasil": ["mi-brasil", "xiaomi", "dl-comercio-e-industria-de-produtos-eletronicos-lt"],
  redmi: ["redmi", "xiaomi", "dl-comercio-e-industria-de-produtos-eletronicos-lt"],
  poco: ["poco", "xiaomi", "dl-comercio-e-industria-de-produtos-eletronicos-lt"],
  "camisaria colombo": ["camisaria-colombo"],
  colombo: ["camisaria-colombo"],
  "shopinfo": ["shopinfo"],
  "malwee": ["malwee"],
  "gazin": ["gazin"],
  "kappesberg": ["kappesberg"],
  "stanley": ["stanley"]
};

function normalizeAdvertiserKey(value) {
  return normalizeFilterText(value).replace(/\s+/g, "-").slice(0, 180);
}
export function brandDomainFor(value) {
  const needle = normalizeFilterText(value);
  return BRAND_DOMAINS.find(([pattern]) => pattern.test(needle))?.[1] || "";
}
export function validHttpsImage(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" && !!url.hostname && !url.username && !url.password
      && !/\.svg(?:$|[?#])|\.ico(?:$|[?#])/i.test(url.href);
  } catch { return false; }
}
export function rasterExtension(value) {
  try { return /\.(?:png|jpe?g|webp)$/i.test(new URL(value).pathname); }
  catch { return false; }
}
export function faviconUrlFor(domain) {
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

async function isRasterImage(value) {
  if (!validHttpsImage(value)) return false;
  try {
    const response = await fetch(value, {
      method: "GET",
      headers: { Accept: "image/webp,image/png,image/jpeg", Range: "bytes=0-0" },
      redirect: "follow",
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS)
    });
    let finalUrl;
    try { finalUrl = new URL(response.url || value); } catch { return false; }
    const mime = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const valid = response.ok && finalUrl.protocol === "https:" && !finalUrl.username && !finalUrl.password
      && ["image/png", "image/jpeg", "image/webp"].includes(mime);
    try { await response.body?.cancel(); } catch {}
    return valid;
  } catch { return false; }
}

async function getManualLogo(env, filterName) {
  const baseUrl = String(env?.SUPABASE_URL || "").replace(/\/+$/, "");
  const apiKey = String(env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_SERVICE_KEY || env?.SUPABASE_ANON_KEY || "").trim();
  if (!baseUrl || !apiKey || !filterName) return "";
  const normalized = normalizeFilterText(filterName);
  const keys = LOGO_ALIASES[normalized] || [normalizeAdvertiserKey(filterName)];
  try {
    const endpoint = new URL(baseUrl + "/rest/v1/lojas_logos");
    endpoint.searchParams.set("select", "anunciante_chave,anunciante_nome,nome_amigavel,logo_url");
    endpoint.searchParams.set("or", "(" + [...new Set(keys)].map(key => "anunciante_chave.eq." + key).join(",") + ")");
    endpoint.searchParams.set("limit", "5");
    const response = await fetch(endpoint, {
      headers: { apikey: apiKey, Authorization: "Bearer " + apiKey, Accept: "application/json", "Accept-Profile": "afiliados" },
      signal: AbortSignal.timeout(1500)
    });
    if (!response.ok) return "";
    const rows = await response.json();
    if (!Array.isArray(rows)) return "";
    for (const row of rows) {
      const logo = String(row?.logo_url || "").trim();
      if (logo && !/companieslogo\.com|MGLU3|t3\.gstatic\.com|favicon|google\.com\/s2\/favicons/i.test(logo) && await isRasterImage(logo)) return logo;
    }
  } catch { return ""; }
  return "";
}

export async function resolveStoreLogo(env, filterName) {
  const local = storeLogoUrl(filterName);
  if (local) return local;
  const manual = await getManualLogo(env, filterName);
  if (manual) return manual;
  const domain = brandDomainFor(filterName);
  const direct = DIRECT_LOGOS[domain] || "";
  if (direct && await isRasterImage(direct)) return direct;
  return LOGO_DEAB;
}

export function getFilters(url) {
  const filters = {};
  for (const key of ["loja", "marca", "categoria", "q"]) {
    const value = cleanFilterName(url.searchParams.get(key));
    if (value) filters[key] = value;
  }
  return filters;
}
export function canonicalFilterUrl(path, filters) {
  const url = new URL(path, BASE_URL);
  for (const key of ["loja", "marca", "categoria", "q"]) {
    if (filters?.[key]) url.searchParams.set(key, filters[key]);
  }
  return url.toString();
}
export function displayFilterName(value) {
  const normalized = normalizeFilterText(value);
  const aliases = {
    magalu: "Magazine Luiza", "magazine luiza": "Magazine Luiza",
    "xiaomi br": "Xiaomi", "mi brasil": "Xiaomi", redmi: "Xiaomi", poco: "Xiaomi",
    "stanley br": "Stanley", "malwee br": "Malwee", "shopinfo br": "Shopinfo",
    "gazin br": "Gazin", "kappesberg br": "Kappesberg",
    colombo: "Camisaria Colombo"
  };
  return aliases[normalized] || cleanFilterName(value);
}
export function buildFilterMetadata(filters) {
  const loja = displayFilterName(filters?.loja || "");
  const marca = displayFilterName(filters?.marca || "");
  const categoria = filters?.categoria || "";
  const query = filters?.q || "";
  let title;
  if (loja) title = "Ofertas Oficiais " + loja;
  else if (marca) title = "Ofertas da Marca " + marca;
  else if (categoria) title = "Ofertas de " + categoria;
  else title = "Resultados para " + query;
  const extras = [
    (!loja && marca) ? "" : (marca && "Marca " + marca),
    (!loja && !marca && categoria) ? "" : (categoria && "Categoria " + categoria),
    (!loja && !marca && !categoria && query) ? "" : (query && "Busca " + query)
  ].filter(Boolean);
  if (extras.length) title += " • " + extras.join(" • ");
  title += " | DEAB Ofertas Incríveis";
  const descriptionParts = [
    marca ? "marca " + marca : "",
    categoria ? "categoria " + categoria : "",
    query ? "termo " + query : ""
  ].filter(Boolean);
  const description = loja
    ? "Indicação DEAB Ofertas Incríveis • Ofertas e produtos da loja oficial " + loja + " com preços monitorados e compra direta no site parceiro."
    : "Indicação DEAB Ofertas Incríveis • Ofertas de " + descriptionParts.join(", ") + " com informações para compra direta no site parceiro.";
  return { title, description, imageAlt: (loja || marca || categoria || query) + " — logo oficial e ofertas na DEAB Ofertas Incríveis" };
}

function replaceHeadTag(html, pattern, replacement) {
  return pattern.test(html) ? html.replace(pattern, replacement) : html.replace(/<\/head>/i, replacement + "\n</head>");
}
export function rewriteFilterMetadata(html, metadata) {
  const title = escapeFilterHtml(metadata.title);
  const description = escapeFilterHtml(metadata.description);
  const image = escapeFilterHtml(metadata.image);
  const imageAlt = escapeFilterHtml(metadata.imageAlt || metadata.title);
  const canonical = escapeFilterHtml(metadata.url);
  let output = html;
  output = replaceHeadTag(output, /<title\b[^>]*>[\s\S]*?<\/title>/i, "<title>" + title + "</title>");
  output = replaceHeadTag(output, /<meta\s+name=["']description["'][^>]*>/i, '<meta name="description" content="' + description + '">');
  output = replaceHeadTag(output, /<meta\s+property=["']og:title["'][^>]*>/i, '<meta property="og:title" content="' + title + '">');
  output = replaceHeadTag(output, /<meta\s+property=["']og:description["'][^>]*>/i, '<meta property="og:description" content="' + description + '">');
  output = replaceHeadTag(output, /<meta\s+property=["']og:image["'][^>]*>/i, '<meta property="og:image" content="' + image + '">');
  output = replaceHeadTag(output, /<meta\s+property=["']og:image:alt["'][^>]*>/i, '<meta property="og:image:alt" content="' + imageAlt + '">');
  output = replaceHeadTag(output, /<meta\s+property=["']og:url["'][^>]*>/i, '<meta property="og:url" content="' + canonical + '">');
  if (/^https:\/\/ofertasincriveis\.deab\.com\.br\/assets\/img\/logos-og\/[a-z0-9-]+-og\.png\?v=1$/i.test(metadata.image || "")) {
    output = replaceHeadTag(output, /<meta\s+property=["']og:image:secure_url["'][^>]*>/i, '<meta property="og:image:secure_url" content="' + image + '">');
    output = replaceHeadTag(output, /<meta\s+property=["']og:image:width["'][^>]*>/i, '<meta property="og:image:width" content="600">');
    output = replaceHeadTag(output, /<meta\s+property=["']og:image:height["'][^>]*>/i, '<meta property="og:image:height" content="600">');
    output = replaceHeadTag(output, /<meta\s+property=["']og:image:type["'][^>]*>/i, '<meta property="og:image:type" content="image/png">');
  }
  output = replaceHeadTag(output, /<meta\s+name=["']twitter:title["'][^>]*>/i, '<meta name="twitter:title" content="' + title + '">');
  output = replaceHeadTag(output, /<meta\s+name=["']twitter:description["'][^>]*>/i, '<meta name="twitter:description" content="' + description + '">');
  output = replaceHeadTag(output, /<meta\s+name=["']twitter:image["'][^>]*>/i, '<meta name="twitter:image" content="' + image + '">');
  output = replaceHeadTag(output, /<link\s+rel=["']canonical["'][^>]*>/i, '<link rel="canonical" href="' + canonical + '">');
  return output;
}
export function canonicalQueryString(filters) {
  const params = new URLSearchParams();
  for (const key of ["loja", "marca", "categoria", "q"]) if (filters?.[key]) params.set(key, filters[key]);
  const value = params.toString();
  return value ? "?" + value : "";
}
