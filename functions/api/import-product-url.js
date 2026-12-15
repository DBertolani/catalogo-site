import { authorizeRequest, json, restHeaders } from "../_utils/telegram.js";
import { inferirMarca } from "../../shared/brand-utils.mjs";
import { loadJoinedAwinAdvertisers, findAwinAdvertiser, buildAwinLink, createLomadeeShortLink, LOMADEE_CHANNELS } from "../_utils/affiliate-links.js";

const isPrivateHost = host => {
  const value = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
  return !value || value === "localhost" || value.endsWith(".localhost") || value.endsWith(".local")
    || /^(?:127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(value)
    || value === "::1" || value.startsWith("fc") || value.startsWith("fd") || value.startsWith("fe80:");
};
function safeHttps(value) {
  const raw = String(value || "").trim();
  const url = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw);
  if (url.protocol !== "https:" || url.username || url.password || isPrivateHost(url.hostname)) {
    throw new Error("Informe uma URL HTTPS pública da loja.");
  }
  return url;
}
const hostMatches = (host, domain) => host === domain || host.endsWith("." + domain);
async function loadAllowedLomadee(auth) {
  const url = new URL(auth.baseUrl + "/rest/v1/anunciantes_lomadee");
  url.searchParams.set("select", "organization_id,nome,dominio,ativo");
  url.searchParams.set("ativo", "eq.true");
  const response = await fetch(url, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("Falha ao validar anunciantes Lomadee (" + response.status + ").");
  return response.json();
}
function decode(value) {
  return String(value || "").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
}
function metaValue(html, key) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const attr = name => tag.match(new RegExp("\\b" + name + "\\s*=\\s*(['\"])(.*?)\\1", "i"))?.[2] || "";
    if ([attr("property"), attr("name")].some(value => value.toLowerCase() === key.toLowerCase())) {
      return decode(attr("content")).trim();
    }
  }
  return "";
}
function readJsonLd(html) {
  const found = [];
  for (const match of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { found.push(JSON.parse(match[1].trim())); } catch { /* JSON-LD inválido */ }
  }
  const products = [];
  const visit = node => {
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (!node || typeof node !== "object") return;
    const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
    if (types.some(value => String(value).toLowerCase() === "product")) products.push(node);
    Object.values(node).forEach(value => { if (value && typeof value === "object") visit(value); });
  };
  found.forEach(visit);
  return products[0] || {};
}
function parsePrice(value) {
  let raw = String(value || "").replace(/[^\d.,]/g, "");
  if (!raw) return 0;
  if (raw.includes(",") && raw.lastIndexOf(",") > raw.lastIndexOf(".")) raw = raw.replace(/\./g, "").replace(",", ".");
  else raw = raw.replace(/,/g, "");
  const number = Number(raw);
  return Number.isFinite(number) && number > 0 ? number : 0;
}
async function fetchProductHtml(startUrl, allowedDomains) {
  let current = safeHttps(startUrl);
  for (let hop = 0; hop < 6; hop++) {
    if (!allowedDomains.some(domain => hostMatches(current.hostname.toLowerCase().replace(/^www\./, ""), domain))) {
      throw new Error("A loja redirecionou para um domínio não aprovado.");
    }
    const response = await fetch(current, {
      method: "GET", redirect: "manual",
      headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": "Mozilla/5.0 (compatible; DEABOffersBot/1.0)" },
      signal: AbortSignal.timeout(12000)
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("Redirecionamento sem destino.");
      current = safeHttps(new URL(location, current).toString());
      continue;
    }
    if (!response.ok) throw new Error("A página da loja respondeu HTTP " + response.status + ".");
    if (!(response.headers.get("content-type") || "").toLowerCase().includes("text/html")) {
      throw new Error("A URL não aponta para uma página HTML de produto ou promoção.");
    }
    return { html: (await response.text()).slice(0, 1500000), url: current.toString() };
  }
  throw new Error("Limite de redirecionamentos da loja excedido.");
}
function metadata(html, pageUrl) {
  const product = readJsonLd(html);
  const offers = Array.isArray(product.offers) ? product.offers[0] : (product.offers || {});
  const rawTitle = metaValue(html, "og:title") || product.name || (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
  const title = decode(String(rawTitle).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 240);
  const rawImage = metaValue(html, "og:image") || metaValue(html, "twitter:image")
    || (Array.isArray(product.image) ? product.image[0] : product.image?.url || product.image) || "";
  let image = "";
  try {
    const parsed = new URL(String(rawImage), pageUrl);
    if (parsed.protocol === "https:" && !isPrivateHost(parsed.hostname)) image = parsed.toString();
  } catch { /* imagem ausente */ }
  const rawPrice = metaValue(html, "product:price:amount") || metaValue(html, "og:price:amount") || offers.price || offers.lowPrice;
  const rawBrand = product.brand?.name || product.brand || metaValue(html, "product:brand") || "";
  const brand = String(rawBrand || inferirMarca(title) || "").trim();
  const store = metaValue(html, "og:site_name") || new URL(pageUrl).hostname.replace(/^www\./, "").split(".")[0].replace(/[-_]/g, " ");
  return { title, image, price: parsePrice(rawPrice), brand, store };
}
function approvedAwinDomains(advertiser) {
  return [...new Set([advertiser.display_url, ...(advertiser.dominios_validos || [])].map(value => {
    try {
      const raw = String(value || "").replace(/^\*\./, "");
      return new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw).hostname.toLowerCase().replace(/^www\./, "");
    } catch { return ""; }
  }).filter(Boolean))];
}
export async function onRequestPost(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    const body = await context.request.json();
    const requested = safeHttps(body?.url);
    const host = requested.hostname.toLowerCase().replace(/^www\./, "");
    const lomadeeRows = await loadAllowedLomadee(auth);
    const lomadee = lomadeeRows.find(row => row.ativo === true && row.dominio
      && hostMatches(host, String(row.dominio).toLowerCase().replace(/^www\./, "")));
    let network, advertiserName, domains, affiliateUrl, advertiser;
    if (lomadee) {
      network = "lomadee";
      advertiserName = lomadee.nome;
      domains = [String(lomadee.dominio).toLowerCase().replace(/^www\./, "")];
      if (!String(context.env?.LOMADEE_API_KEY || "").trim()) {
        return json({ ok: false, error: "LOMADEE_API_KEY não configurada no Cloudflare Pages." }, 503);
      }
    } else {
      const joined = await loadJoinedAwinAdvertisers(auth);
      advertiser = findAwinAdvertiser(requested.toString(), joined);
      if (!advertiser) {
        return json({ ok: false, error: "Domínio não pertence a um anunciante ativo da Lomadee nem a um programa joined da Awin 750521." }, 422);
      }
      network = "awin";
      advertiserName = advertiser.nome;
      domains = approvedAwinDomains(advertiser);
    }
    const page = await fetchProductHtml(requested.toString(), domains);
    const data = metadata(page.html, page.url);
    const domainAlias = host === "mibrasil.com.br" || host.endsWith(".mibrasil.com.br") ? "Xiaomi" : "";
    if (network === "lomadee") {
      const shortLink = await createLomadeeShortLink({
        url: page.url, organizationId: lomadee.organization_id,
        channelId: LOMADEE_CHANNELS.site, apiKey: String(context.env?.LOMADEE_API_KEY || "")
      });
      affiliateUrl = shortLink.url;
    } else {
      const joined = await loadJoinedAwinAdvertisers(auth);
      advertiser = findAwinAdvertiser(page.url, joined);
      if (!advertiser) return json({ ok: false, error: "O destino final não corresponde mais ao anunciante joined da Awin." }, 422);
      affiliateUrl = buildAwinLink(page.url, advertiser, "750521", "site_ofertas");
      advertiserName = advertiser.nome;
    }
    return json({
      ok: true, rede: network, anunciante: domainAlias || data.store || advertiserName,
      titulo: data.title || advertiserName, marca: data.brand || inferirMarca(data.title, domainAlias, advertiserName) || null,
      preco_atual: data.price, imagem_url: data.image, url_original: page.url, url_afiliado: affiliateUrl
    });
  } catch (error) {
    const message = error?.message || "Falha ao importar página de produto.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401
      : /HTTPS|URL|domínio|redirecionou|HTML/i.test(message) ? 400 : 500;
    return json({ ok: false, error: message }, status);
  }
}
