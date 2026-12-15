import { authorizeRequest, json, restHeaders } from "../_utils/telegram.js";
import {
  loadJoinedAwinAdvertisers, findAwinAdvertiser, buildAwinLink,
  createLomadeeShortLink, LOMADEE_CHANNELS, isMagaluOffer
} from "../_utils/affiliate-links.js";
import { inferirMarca } from "../../shared/brand-utils.mjs";

const PRIVATE = host => {
  const value = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
  return !value || value === "localhost" || value.endsWith(".localhost") || value.endsWith(".local")
    || /^(?:127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(value)
    || value === "::1" || value.startsWith("fc") || value.startsWith("fd") || value.startsWith("fe80:");
};
function safeUrl(value) {
  const url = new URL(String(value || ""));
  if (url.protocol !== "https:" || url.username || url.password || PRIVATE(url.hostname)) throw new Error("Informe uma URL HTTPS pública.");
  return url;
}
const hostMatches = (host, domain) => host === domain || host.endsWith("." + domain);
async function loadLomadee(auth) {
  const url = new URL(auth.baseUrl + "/rest/v1/anunciantes_lomadee");
  url.searchParams.set("select", "organization_id,nome,dominio,ativo");
  url.searchParams.set("ativo", "eq.true");
  const response = await fetch(url, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("Falha ao consultar anunciantes Lomadee (" + response.status + ").");
  return response.json();
}
async function resolveMagaluUrl(input) {
  let current = safeUrl(input);
  for (let hop = 0; hop < 6; hop++) {
    const host = current.hostname.toLowerCase().replace(/^www\./, "");
    if (/^(?:magazinevoce\.com\.br|magazineluiza\.com\.br)$/.test(host)) return current;
    if (!/^(?:maga\.lu|magalu\.vc|magalu\.com(?:\.br)?|divulgador\.magalu\.com)$/.test(host)) throw new Error("O destino não pertence à Magalu.");
    const response = await fetch(current, {
      method: "GET", redirect: "manual",
      headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0 (compatible; DEABOffersBot/1.0)" },
      signal: AbortSignal.timeout(10000)
    });
    const location = response.headers.get("location");
    if (![301,302,303,307,308].includes(response.status) || !location) throw new Error("Não foi possível resolver o link curto Magalu.");
    current = safeUrl(new URL(location, current).toString());
  }
  throw new Error("Limite de redirecionamentos Magalu excedido.");
}
function buildMagaluAffiliate(value) {
  const url = new URL(value);
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  let path = url.pathname;
  if (host === "magazinevoce.com.br") {
    const parts = path.split("/").filter(Boolean);
    if (parts[0] === "magazineadbertolani") return url.toString();
    if (parts.length && /^magazine/i.test(parts[0])) parts.shift();
    path = "/" + parts.join("/");
  }
  if (host === "magazineluiza.com.br") {
    if (!/\/(?:produto\/)?p\//i.test(path)) throw new Error("O link Magalu não contém um código de produto /p/ para converter.");
    path = path.replace(/^\/(?:produto\/)?p\//i, "/p/");
  }
  if (!/\/p\/[^/]+/i.test(path)) throw new Error("A URL Magalu precisa apontar para um produto individual.");
  return "https://www.magazinevoce.com.br/magazineadbertolani" + path + url.search;
}
function isExternalAffiliateUrl(url) {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const params = [...url.searchParams.keys()].map(key => key.toLowerCase());
  const affiliateParams = ["aff", "affid", "aff_id", "affiliate", "affiliate_id", "ref", "refid", "partner", "partner_id", "tag", "clickref", "subid", "sub_id", "aff_fcid", "aff_fsk", "matt_tool", "matt_word"];
  const hasAffiliateParam = params.some(key => affiliateParams.includes(key));
  if (/(?:^|\.)hotmart\.com(?:\.br)?$|(?:^|\.)hotm\.art$/i.test(host)) {
    return /^(?:go|pay)\.hotmart\.com$/i.test(host) || /(?:^|\.)hotm\.art$/i.test(host);
  }
  if (host === "amzn.to") return true;
  if (/(?:^|\.)amazon\.com(?:\.br)?$/i.test(host)) return url.searchParams.has("tag");
  if (/(?:^|\.)(?:eduzz\.com|kiwify\.com\.br|monetizze\.com\.br|braip\.com|perfectpay\.com\.br)$/i.test(host)) return hasAffiliateParam || /^(?:sun|pay|go)\./i.test(host);
  return hasAffiliateParam;
}

function htmlMeta(html, key) {
  const tags = String(html || "").match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const attr = name => tag.match(new RegExp("\\b" + name + "\\s*=\\s*([\\x22\\x27])(.*?)\\1", "i"))?.[2] || "";
    if ([attr("property"), attr("name")].some(value => value.toLowerCase() === key.toLowerCase())) return attr("content").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"');
  }
  return "";
}
function readProductJsonLd(html) {
  for (const match of String(html || "").matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const pending = [JSON.parse(match[1])];
      while (pending.length) {
        const node = pending.pop();
        if (Array.isArray(node)) { pending.push(...node); continue; }
        if (!node || typeof node !== "object") continue;
        const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
        if (types.some(type => String(type).toLowerCase() === "product")) return node;
        Object.values(node).forEach(value => { if (value && typeof value === "object") pending.push(value); });
      }
    } catch { /* ignora JSON-LD inválido */ }
  }
  return {};
}
function parsePrice(value) {
  const raw = String(value ?? "").replace(/[^\d.,]/g, "");
  if (!raw) return 0;
  const normalized = raw.includes(",") && raw.lastIndexOf(",") > raw.lastIndexOf(".")
    ? raw.replace(/\./g, "").replace(",", ".") : raw.replace(/,/g, "");
  const number = Number(normalized);
  return Number.isFinite(number) && number > 0 ? number : 0;
}
async function metadata(url) {
  try {
    const response = await fetch(url, {
      headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": "Mozilla/5.0 (compatible; DEABOffersBot/1.0)" },
      redirect: "follow", signal: AbortSignal.timeout(9000)
    });
    if (!response.ok || !(response.headers.get("content-type") || "").includes("text/html")) return {};
    const html = (await response.text()).slice(0, 1200000);
    const product = readProductJsonLd(html);
    const imageValue = htmlMeta(html, "og:image") || htmlMeta(html, "twitter:image")
      || (Array.isArray(product.image) ? product.image[0] : product.image?.url || product.image) || "";
    let image = "";
    try {
      const parsed = new URL(typeof imageValue === "string" ? imageValue : imageValue?.url || "", url);
      if (parsed.protocol === "https:" && !PRIVATE(parsed.hostname)
        && !/\.ico(?:$|[?#])|google\.com\/s2\/favicons|favicon/i.test(parsed.toString())) image = parsed.toString();
    } catch {}
    const offers = Array.isArray(product.offers) ? product.offers[0] : (product.offers || {});
    const rawTitle = htmlMeta(html, "og:title") || product.name || (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
    const title = String(rawTitle).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
    const price = parsePrice(htmlMeta(html, "product:price:amount") || offers.price || offers.lowPrice);
    const brand = String(product.brand?.name || product.brand || htmlMeta(html, "product:brand") || "").trim();
    return { title, image, price, brand };
  } catch { return {}; }
}
export async function onRequestPost(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    const body = await context.request.json();
    const requested = safeUrl(body?.url);
    const host = requested.hostname.toLowerCase().replace(/^www\./, "");
    const suppliedTitle = String(body?.titulo || "").trim().slice(0, 240);
    const suppliedImage = String(body?.imagem_url || "").trim();
    const suppliedPrice = parsePrice(body?.preco_atual);
    let rede = "", anunciante = "", urlAfiliado = "", destino = requested.toString();

    if (isMagaluOffer(requested.toString()) || /^magalu\.com(?:\.br)?$/i.test(host)) {
      const final = await resolveMagaluUrl(requested.toString());
      destino = final.toString();
      urlAfiliado = buildMagaluAffiliate(destino);
      rede = "magalu"; anunciante = "Magazine Luiza";
    } else {
      const lomadeeRows = await loadLomadee(auth);
      const lomadee = lomadeeRows.find(row => row.dominio && hostMatches(host, String(row.dominio).toLowerCase().replace(/^www\./, "")));
      if (lomadee) {
        const key = String(context.env?.LOMADEE_TOKEN || context.env?.LOMADEE_API_KEY || "").trim();
        if (!key) return json({ ok: false, error: "LOMADEE_TOKEN/LOMADEE_API_KEY não configurada no Cloudflare Pages." }, 503);
        const short = await createLomadeeShortLink({ url: destino, organizationId: lomadee.organization_id, channelId: LOMADEE_CHANNELS.site, apiKey: key });
        urlAfiliado = typeof short.url === "string" ? short.url : (short.url?.url || short.url?.shortUrl || "");
        if (!urlAfiliado) throw new Error("A Lomadee não retornou o link curto.");
        rede = "lomadee"; anunciante = lomadee.nome;
      } else {
        const advertisers = await loadJoinedAwinAdvertisers(auth);
        const advertiser = findAwinAdvertiser(destino, advertisers);
        if (advertiser) {
          urlAfiliado = buildAwinLink(destino, advertiser, "750521", "site_ofertas");
          rede = "awin"; anunciante = advertiser.nome;
        } else if (isExternalAffiliateUrl(requested)) {
          rede = "outros";
          anunciante = /hotmart|hotm\.art/i.test(host) ? "Hotmart" : host;
          urlAfiliado = destino;
        } else {
          return json({ ok: false, error: "Domínio sem anunciante aprovado na Awin/Lomadee, não é Magalu e não foi reconhecido como link afiliado externo." }, 422);
        }
      }
    }
    const extracted = suppliedTitle && suppliedImage && suppliedPrice ? {} : await metadata(destino);
    const titulo = suppliedTitle || extracted.title || anunciante || new URL(destino).hostname;
    const imagem = /^https:\/\//i.test(suppliedImage) && !/\.ico(?:$|[?#])|google\.com\/s2\/favicons|favicon/i.test(suppliedImage)
      ? suppliedImage : extracted.image || "";
    return json({
      ok: true, rede, anunciante, titulo,
      marca: extracted.brand || inferirMarca(titulo, anunciante) || null,
      preco_atual: suppliedPrice || extracted.price || 0,
      imagem_url: imagem, url_original: destino, url_afiliado: urlAfiliado
    });
  } catch (error) {
    const message = error?.message || "Falha ao gerar link afiliado.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401
      : /HTTPS|URL|domínio|Magalu|produto|redirecionamento/i.test(message) ? 400 : 500;
    return json({ ok: false, error: message }, status);
  }
}
