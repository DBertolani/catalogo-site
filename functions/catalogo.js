const BASE_URL = "https://ofertasincriveis.deab.com.br";
const LOGO_DEAB = BASE_URL + "/logo.png";
const CONFIG_TIMEOUT_MS = 5000;
const IMAGE_TIMEOUT_MS = 4000;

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

const DIRECT_LOGOS = [
  [/\bstanley\b/i, "https://www.stanley1913.com/cdn/shop/files/Stanley_Horizontal_x320_b3ec2ef4-fa76-454a-b900-c4055137902d.webp?height=628&pad_color=fff&v=1706751331&width=1200"],
  [/\bmagazine\s*luiza\b|\bmagalu\b/i, "https://companieslogo.com/img/orig/MGLU3.SA-1213db92.png?t=1720244492"]
];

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
  if (rasterExtension(url)) return true;
  try {
    const response = await fetch(url, {
      method: "HEAD",
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS)
    });
    const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    return response.ok && ["image/png", "image/jpeg", "image/webp"].includes(type);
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
  const apiKey = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || "");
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

async function resolveLogo(env, filterName) {
  const configured = await getConfiguredLogo(env, filterName);
  if (configured) return configured;

  const direct = DIRECT_LOGOS.find(([pattern]) => pattern.test(filterName))?.[1] || "";
  if (direct && await isRasterImage(direct)) return direct;
  return LOGO_DEAB;
}

function getFilter(url) {
  for (const key of ["loja", "marca", "categoria"]) {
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
  if (!filter) return env.ASSETS.fetch(request);

  const templateUrl = new URL("/catalogo.html", url.origin);
  const templateRequest = new Request(templateUrl, { method: request.method, headers: request.headers });
  const asset = await env.ASSETS.fetch(templateRequest);
  if (!asset.ok) return asset;

  const name = filter.value;
  const title = filter.key === "marca"
    ? "Ofertas da Marca " + name + " | DEAB Ofertas Incríveis"
    : filter.key === "categoria"
      ? "Ofertas de " + name + " | DEAB Ofertas Incríveis"
      : "Ofertas Oficiais " + name + " | DEAB Ofertas Incríveis";
  const description = filter.key === "categoria"
    ? "Confira ofertas e produtos da categoria " + name + " com preços monitorados e descontos reais na DEAB Ofertas Incríveis."
    : "Confira ofertas e produtos de " + name + " com preços monitorados e descontos reais. Encontre oportunidades nas lojas oficiais com a DEAB Ofertas Incríveis.";
  const image = await resolveLogo(env, name);
  const html = rewriteMetadata(await asset.text(), { title, description, image });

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
  resolveLogo
};
