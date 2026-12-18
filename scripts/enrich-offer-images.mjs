import { storeLogoPath, storeLogoUrl } from "../shared/store-logos.mjs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const KEY = String(process.env.SUPABASE_SERVICE_KEY || "").trim();
const LOMADEE_KEY = String(process.env.LOMADEE_API_KEY || "").trim();
const FORCE = String(process.env.FORCE_RECHECK || "false").toLowerCase() === "true";
const DRY_RUN = String(process.env.DRY_RUN || "false").toLowerCase() === "true";
const FALLBACK = "https://ofertasincriveis.deab.com.br/logo.png";
const RASTER = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/bmp", "image/tiff"]);
const QUEUE_IMAGE_ORIGINS = Object.freeze([
  "upload_admin", "link_colado", "pagina_oferta", "logo_anunciante",
  "logo_deab", "nenhuma", "capa_vitrine", "telegram_post"
]);
const QUEUE_IMAGE_FRAMINGS = Object.freeze(["contain", "cover"]);
const QUEUE_IMAGE_ORIGIN_SET = new Set(QUEUE_IMAGE_ORIGINS);
const QUEUE_IMAGE_FRAMING_SET = new Set(QUEUE_IMAGE_FRAMINGS);
const norm = v => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const tokens = v => [...new Set(norm(v).split(" ").filter(x => x.length > 2))];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const signal = ms => AbortSignal.timeout(ms);

function safeUrl(value, base) {
  try {
    const u = new URL(String(value || ""), base);
    const h = u.hostname.toLowerCase();
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password || !h
      || h === "localhost" || h.endsWith(".local")
      || /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)
      || h === "::1" || h.startsWith("fc") || h.startsWith("fd")
      || /\.svg(?:$|[?#])/i.test(u.href)) return null;
    return u;
  } catch { return null; }
}
function decode(v) {
  return String(v || "").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
}
function genericImage(v) {
  const value = String(v || "").toLowerCase();
  return ["t3.gstatic.com", "google.com/s2/favicons", "faviconv2", "placeholder", "no_image", "no-image",
    "image_not_available", "image-not-available", "unavailable", "default-banner",
    "ofertasincriveis.deab.com.br/logo.png"].some(x => value.includes(x)) || /\/favicon(?:\.[a-z0-9]+)?(?:$|[?#])/i.test(value) || /\/logo\.png(?:$|[?#])/i.test(value)
    || /\/(?:login|error|404)(?:[/?#.]|$)|\.svg(?:$|[?#])/i.test(value);
}
function obviousStoreDomain(value) {
  const host = hostOf(value);
  if (!host) return "";
  const map = [
    ["carrefourbr.vtexassets.com", "carrefour.com.br"],
    ["carrefourbr.vtexassets.com.br", "carrefour.com.br"],
    ["carrefourbr.vteximg.com.br", "carrefour.com.br"],
    ["samsungbrshop.vteximg.com.br", "samsung.com"],
    ["samsungbrshop.vtexassets.com.br", "samsung.com"],
    ["a-static.mlcdn.com.br", "magazineluiza.com.br"],
    ["malwee.vtexassets.com", "malwee.com.br"],
    ["gazin-marketplace.s3.amazonaws.com", "gazin.com.br"],
    ["mibrasil.com.br", "mi.com"],
    ["brmotorolanew.vtexassets.com", "motorola.com.br"],
    ["motobr.com.br", "motobr.com.br"]
  ];
  return map.find(([needle]) => host.includes(needle))?.[1] || "";
}
function isInfluencerMagaluLogo(value) {
  return /logo_influ_magalu/i.test(String(value || ""));
}
function isProductSpecificMagalu(row) {
  if (norm(row?.rede) !== "magalu") return false;
  if (/^magalu:vitrine:/i.test(String(row?.origem_chave || "")) || /vitrine/i.test(String(row?.badge || ""))) return false;
  if (genericOfferTitle(row?.titulo || "")) return false;
  const urls = [row?.link_afiliado, row?.url_afiliado, row?.url_original].filter(Boolean).join(" ");
  return /^magalu:prod:/i.test(String(row?.origem_chave || ""))
    || /magazinevoce\.com\.br\/[^\s]*\/p\/[^\s/]+/i.test(urls)
    || Boolean(row?.codigo_externo);
}
function isTelegramCdnUrl(value) {
  const host = hostOf(value);
  return /^cdn\d+\.telesco\.pe$/i.test(host);
}
function shouldProbeExistingImage(value) {
  return isTelegramCdnUrl(value);
}
async function probeTelegramCdnImage(value, fetchImpl = fetch, diagnostics = []) {
  const url = safeUrl(value);
  if (!url || url.protocol !== "https:" || !isTelegramCdnUrl(url.href)) return false;
  let head = null, headError = "";
  try {
    head = await fetchImpl(url.href, {
      method: "HEAD", redirect: "follow", headers: { Accept: "image/*" },
      signal: AbortSignal.timeout(5000)
    });
  } catch (error) { headError = error?.name || error?.message || "erro"; }
  const describe = response => {
    const mime = String(response?.headers?.get("content-type") || "").split(";")[0].trim().toLowerCase();
    return { status: response?.status || 0, mime, final: safeUrl(response?.url || url.href) };
  };
  const info = describe(head);
  const validHead = !!head && [200, 206].includes(info.status)
    && /^image\//.test(info.mime) && !!info.final && !genericImage(info.final.href);
  if (validHead) {
    diagnostics.push("telegram_cdn: HEAD " + info.status + " " + info.mime + " (válido)");
    try { head.body?.cancel(); } catch {}
    return true;
  }
  try { head?.body?.cancel(); } catch {}
  if (head && ![403, 405, 501].includes(info.status)) {
    diagnostics.push("telegram_cdn: HEAD " + info.status + " " + (info.mime || "sem MIME") + " (inválido; sem fallback para esse status)");
    return false;
  }
  let ranged = null, rangeError = "";
  try {
    ranged = await fetchImpl(url.href, {
      method: "GET", redirect: "follow",
      headers: { Accept: "image/*", Range: "bytes=0-0" },
      signal: AbortSignal.timeout(5000)
    });
  } catch (error) { rangeError = error?.name || error?.message || "erro"; }
  const rangeInfo = describe(ranged);
  try { ranged?.body?.cancel(); } catch {}
  const validRange = !!ranged && [200, 206].includes(rangeInfo.status)
    && /^image\//.test(rangeInfo.mime) && !!rangeInfo.final && !genericImage(rangeInfo.final.href);
  diagnostics.push("telegram_cdn: HEAD " + (head ? info.status + " " + (info.mime || "sem MIME") : "erro/timeout " + headError)
    + "; GET Range " + (ranged ? rangeInfo.status + " " + (rangeInfo.mime || "sem MIME") : "erro/timeout " + rangeError)
    + (validRange ? " (válido)" : " (inválido)"));
  return validRange;
}
async function validateTelegramCdnImage(value, fetchImpl = fetch, diagnostics = []) {
  if (!isTelegramCdnUrl(value)) return true;
  return probeTelegramCdnImage(value, fetchImpl, diagnostics);
}
function cleanTitle(value) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ")
    .replace(/^\s*(?:(?:\d{1,3}\s*%\s*off|oferta(?:\s+relâmpago)?|oferta relampago|promoção|promocao|lançamento|lancamento|cupom|outlet|desconto|novidade|destaque|exclusivo|super oferta|black friday|imperdível|imperdivel)\s*[:|-]?\s*)+/i, "")
    .replace(/\s+(?:por|a partir de)\s+R\$\s*[\d.,]+.*$/i, "").trim();
}
function modelSignature(value) {
  const title = norm(cleanTitle(value));
  const patterns = [
    [/\bredmi note (\d+[a-z]?)\b/, "redmi-note-$1"],
    [/\bredmi pad (\d+[a-z]?)\b/, "redmi-pad-$1"],
    [/\bredmi (a\d+[a-z]?)\b/, "redmi-$1"],
    [/\bsmart band (\d+[a-z]?)\b/, "smart-band-$1"],
    [/\brobot vacuum (s\d+[a-z]?)\b/, "robot-vacuum-$1"],
    [/\bpoco ([a-z]?\d+)(?: (pro|max|ultra))?\b/, "poco-$1-$2"],
    [/\bgalaxy ([samz]\d+[a-z]?)\b/, "galaxy-$1"],
    [/\biphone (\d+)(?: (pro|max|plus))?\b/, "iphone-$1-$2"],
    [/\bedge (\d+[a-z]?)\b/, "edge-$1"],
    [/\baspire (?:go )?(\d+[a-z]?)\b/, "aspire-$1"],
    [/\bthinkpad ([a-z]\d+[a-z]?)\b/, "thinkpad-$1"]
  ];
  for (const [pattern, format] of patterns) {
    const match = title.match(pattern);
    if (match) return format.replace(/\$(\d+)/g, (_, index) => match[Number(index)] || "").replace(/-+$/g, "");
  }
  const code = title.match(/\b(s\d{2,}[a-z]?|[a-z]{1,3}\d{1,3}[a-z]{0,2})\b/);
  return code ? code[1] : "";
}
function productCategory(title, explicit = "") {
  const t = norm(title), c = norm(explicit);
  let inferred = "";
  if (/smart band|pulseira|smartwatch|relogio inteligente/.test(t)) inferred = "wearables";
  else if (/robot vacuum|aspirador|aspirador de po|robo aspirador|sabao|detergente|desinfetante/.test(t)) inferred = "limpeza";
  else if (/tablet|ipad|redmi pad|smartphone|celular|iphone|redmi note|redmi a|poco/.test(t)) inferred = "dispositivos moveis";
  else if (/notebook|laptop|macbook|thinkpad|chromebook/.test(t)) inferred = "computadores";
  else if (/televisor|smart tv|\btv\b/.test(t)) inferred = "televisores";
  else if (/ar condicionado|air fryer|fritadeira|geladeira|refrigerador|microondas|fogao|lavadora|lava loucas|ventilador|purificador/.test(t)) inferred = "eletrodomesticos";
  else if (/absorvente|higiene pessoal|fralda|shampoo|condicionador|perfume|protetor solar|creme hidratante|cosmetico|sabonete|oleo capilar|oleo extraordinario|loreal|elseve/.test(t)) inferred = "higiene";
  else if (/camiseta|camisa|jaqueta|vestido|calca|bermuda|roupa|malwee|tenis|sapato|bota/.test(t)) inferred = "vestuario";
  else if (/panela|cuscuzeira|frigideira|cozinha|garrafa termica|copo termico|jarra|talher/.test(t)) inferred = "cozinha";
  else if (/whisky|vinho|cerveja|gin|vodka|bebida|refrigerante|suco|cafe|cha|chocolate|macarrao|biscoito|snack|tempero|maionese|leite|queijo|bombom|capsula de cafe|achocolatado/.test(t)) inferred = "alimentos";
  else if (/fone|headphone|caixa de som|speaker|controle|console|dualsense|ps5|videogame/.test(t)) inferred = "eletronicos";
  else if (/pneu|bicicleta|carro|moto|capacete|autopeca/.test(t)) inferred = "automotivo";
  else if (/sofa|cama|cortina|mesa|cadeira|colchao|organizador|maleta|tapete|luminaria|travesseiro/.test(t)) inferred = "casa";
  else if (/bola|halter|esteira|fitness|academia|esporte/.test(t)) inferred = "esportes";
  else if (/utilidade|garrafa|copo|mala|mochila/.test(t)) inferred = "utilidades";
  let category = /celular|smartphone|tablet/.test(c) ? "dispositivos moveis"
    : /wearable|smartwatch/.test(c) ? "wearables"
    : /higiene|beleza|cuidados pessoais/.test(c) ? "higiene"
    : /roupa|vestuario|moda/.test(c) ? "vestuario"
    : /computador|informatica|notebook/.test(c) ? "computadores"
    : /limpeza|aspirador/.test(c) ? "limpeza"
    : /cozinha|panelas/.test(c) ? "cozinha"
    : /televis|tv/.test(c) ? "televisores"
    : /eletrodomestico|eletroportatil/.test(c) ? "eletrodomesticos"
    : /alimento|bebida|supermercado/.test(c) ? "alimentos"
    : /audio|games|eletronicos/.test(c) ? "eletronicos"
    : /casa|decoracao|moveis/.test(c) ? "casa"
    : /automotivo|pneus/.test(c) ? "automotivo"
    : /esporte|fitness/.test(c) ? "esportes"
    : /utilidades/.test(c) ? "utilidades" : "";
  if (category === "eletrodomesticos" && ["limpeza", "cozinha"].includes(inferred)) category = inferred;
  if (category === "eletronicos" && ["wearables", "dispositivos moveis", "computadores", "televisores"].includes(inferred)) category = inferred;
  if (category === "casa" && ["limpeza", "cozinha", "utilidades"].includes(inferred)) category = inferred;
  if (inferred && category && inferred !== category) return "";
  return inferred || category;
}
function brandIdentity(item = {}, title = "") {
  const productText = norm([item.marca, item.brand, title].filter(Boolean).join(" "));
  const advertiser = norm([item.anunciante, item.loja].filter(Boolean).join(" "));
  if (/xiaomi|redmi|poco|mi brasil/.test(productText) || (/dl comercio|mibrasil/.test(advertiser) && /robot vacuum|smart band|s40c|redmi|poco/.test(productText))) return "xiaomi";
  if (/samsung|galaxy/.test(productText)) return "samsung";
  if (/apple|iphone|ipad|macbook/.test(productText)) return "apple";
  if (/motorola|moto g/.test(productText)) return "motorola";
  if (/acer|aspire/.test(productText)) return "acer";
  if (/malwee/.test(productText)) return "malwee";
  if (/electrolux/.test(productText)) return "electrolux";
  if (/\blg\b/.test(productText)) return "lg";
  if (/midea/.test(productText)) return "midea";
  if (/philco/.test(productText)) return "philco";
  if (/britania/.test(productText)) return "britania";
  if (/\btcl\b/.test(productText)) return "tcl";
  if (/lenovo|thinkpad/.test(productText)) return "lenovo";
  if (/sony|playstation/.test(productText)) return "sony";
  if (/\bjbl\b/.test(productText)) return "jbl";
  if (/\bhp\b/.test(productText)) return "hp";
  if (/dell/.test(productText)) return "dell";
  if (/loreal|elseve/.test(productText)) return "loreal";
  if (/nivea/.test(productText)) return "nivea";
  if (/\bomo\b/.test(productText)) return "omo";
  if (/nissin/.test(productText)) return "nissin";
  if (/nestle|nescau/.test(productText)) return "nestle";
  if (/tramontina/.test(productText)) return "tramontina";
  if (/westlake/.test(productText)) return "westlake";
  return "";
}
function isProductSpecificTitle(value, advertiser = "", brand = "") {
  const title = cleanTitle(value);
  if (!title) return false;
  const signature = modelSignature(title);
  const category = productCategory(title);
  const genericCampaign = /\b(?:outlet|bota fora|selecao|lista de ofertas|ofertas selecionadas|cupom|campanha|site todo|ganhe|compras acima|desconto nos combos|natal|black friday|ate durarem os estoques|colecao|leve 3 pague 2|segunda unidade|a partir de|frete gratis)\b/i.test(norm(value));
  if (signature && category) return true;
  if (genericCampaign) return false;
  return Boolean(category && tokens(title).length >= 3 && (brandIdentity({ anunciante: advertiser, marca: brand }, title) || advertiser));
}
function isProductSpecificOffer(row = {}) {
  return isProductSpecificMagalu(row) || isProductSpecificTitle(row.titulo || row.nome_promocao || "", row.anunciante || row.loja, row.marca);
}
function healthyExistingImage(value, advertiser = "", row = null) {
  const u = safeUrl(value);
  if (row?.__telegramCdnInvalid === true || row?.__manualStoreLogo === true
    || row?.__catalogImageMismatch === true || row?.__genericCampaignImage === true
    || row?.__lomadeeCampaignMismatch === true) return false;
  if (!u || u.protocol !== "https:" || genericImage(u.href)) return false;
  if (!imageCompatibleForAdvertiser(u.href, advertiser)) return false;
  if (row?.__catalogImageMismatch === false) return true;
  if (isInfluencerMagaluLogo(u.href) && isProductSpecificMagalu(row)) return false;
  if (/(capa|cover|category|categoria|banner-generico|generic-banner)/i.test(u.href)) return false;
  const sourceStore = obviousStoreDomain(u.href);
  const expectedStore = domainForAdvertiser(advertiser);
  if (sourceStore && expectedStore && sourceStore !== expectedStore) return false;
  return true;
}
function imageQuality(value, stage = "") {
  const url = String(value || "").toLowerCase();
  if (!url) return 0;
  if (stage === "telegram_post" || isTelegramCdnUrl(url)) return 3.5;
  if (stage === "manual_store_logo") return 2.75;
  if (stage === "deab_fallback" || url.includes("ofertasincriveis.deab.com.br/logo.png")) return 1;
  if (genericImage(url)) return 0;
  if (stage === "local_store_logo" || /\/assets\/img\/logos\/[a-z0-9-]+\.png(?:[?#]|$)/i.test(url)) return 2.5;
  if (stage === "official_store_logo" || /(logo|brand|marca)/i.test(url)) return 2;
  if (stage === "lomadee_api_banner" || /(banner|campaign|creative)/i.test(url)) return 3;
  return 4;
}
function canReplaceImage(oldUrl, nextUrl, nextStage, advertiser = "", row = null) {
  if (!nextUrl || nextUrl === oldUrl || !imageCompatibleForAdvertiser(nextUrl, advertiser)) return false;
  if (isTelegramCdnUrl(nextUrl) && isInfluencerMagaluLogo(oldUrl)) return true;
  if (row?.__genericCampaignImage || row?.__catalogImageMismatch || row?.__lomadeeCampaignMismatch) return true;
  if (!healthyExistingImage(oldUrl, advertiser, row)) return true;
  const oldStage = row?.__oldImageStage || (row?.__manualStoreLogo ? "manual_store_logo" : "");
  return imageQuality(nextUrl, nextStage) > imageQuality(oldUrl, oldStage);
}
function genericOfferTitle(value) {
  if (isProductSpecificTitle(value)) return false;
  return /(?:^|[^a-z0-9])(?:cupom|outlet|bota fora|seleção|selecao|lista de|produtos pet|natal|oferta magalu|desconto no site|% off|até|ate|desconto|site todo|campanha|ganhe|compras acima|combos|vitrine|ofertas selecionadas|coleção|colecao|segunda unidade|leve 3 pague 2|frete gratis|a partir de)(?=$|[^a-z0-9])/i.test(String(value || ""));
}
function storeIdentity(value) {
  const n = norm(value);
  const known = domainForAdvertiser(value);
  if (known) return known;
  const host = hostOf(value);
  if (host) return host;
  const aliases = [
    [/^(magazine luiza|magalu|magazine luiza sa|magazine luiza s a)$/, "magazineluiza.com.br"],
    [/^(carrefour|carrefour comercio e industria)$/, "carrefour.com.br"],
    [/^(dl comercio|dl comercio e industria de produtos eletronicos lt|dl comercio e industria de produtos eletronicos ltda|xiaomi|mi brasil)$/, "mi.com"],
    [/^gazin$/, "gazin.com.br"],
    [/^(malwee|malwee malhas)$/, "malwee.com.br"]
  ];
  for (const [pattern, identity] of aliases) if (pattern.test(n)) return identity;
  return n;
}
function sameAdvertiser(a, b) {
  return !!String(a || "").trim() && !!String(b || "").trim() && storeIdentity(a) === storeIdentity(b);
}
async function get(url, init = {}, ms = 8000) {
  return fetch(url, { ...init, signal: signal(ms) });
}
async function validateRaster(value, fetchImpl = fetch, diagnostics = []) {
  const u = safeUrl(value);
  if (!u || genericImage(u.href)) return "";
  if (isTelegramCdnUrl(u.href)) {
    return await validateTelegramCdnImage(u.href, fetchImpl, diagnostics) ? u.href : "";
  }
  try {
    let r = await fetchImpl(u.href, {
      method: "HEAD", redirect: "follow",
      headers: { Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5" },
      signal: AbortSignal.timeout(8000)
    });
    if (r.status === 405 || r.status === 501) {
      r = await fetchImpl(u.href, {
        method: "GET", redirect: "follow",
        headers: { Accept: "image/*", Range: "bytes=0-0" },
        signal: AbortSignal.timeout(8000)
      });
    }
    const final = safeUrl(r.url || u.href);
    const type = String(r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    try { r.body?.cancel(); } catch {}
    return [200, 206].includes(r.status) && final && RASTER.has(type) && !genericImage(final.href) ? final.href : "";
  } catch { return ""; }
}
function imageCandidates(html, page) {
  const found = [];
  for (const tag of String(html || "").match(/<meta\b[^>]*>/gi) || []) {
    const key = (tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
    if (!/^(?:og:image(?::secure_url)?|twitter:image)$/i.test(key)) continue;
    const raw = (tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
    const u = safeUrl(decode(raw), page);
    if (u && !genericImage(u.href)) found.push(u.href);
  }
  for (const m of String(html || "").matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const stack = [JSON.parse(m[1])];
      while (stack.length) {
        const x = stack.pop();
        if (Array.isArray(x)) { stack.push(...x); continue; }
        if (!x || typeof x !== "object") continue;
        const types = Array.isArray(x["@type"]) ? x["@type"] : [x["@type"]];
        if (types.some(t => String(t).toLowerCase() === "product")) {
          for (const item of (Array.isArray(x.image) ? x.image : [x.image])) {
            const raw = typeof item === "string" ? item : item?.url || item?.contentUrl || "";
            const u = safeUrl(decode(raw), page);
            if (u && !genericImage(u.href)) found.push(u.href);
          }
        }
        for (const v of Object.values(x)) if (v && typeof v === "object") stack.push(v);
      }
    } catch {}
  }
  return [...new Set(found)];
}
async function firstValid(values, advertiser = "", candidateName = "", row = null, diagnostics = []) {
  for (const value of [...new Set(values.filter(Boolean))]) {
    if (!imageCompatibleForAdvertiser(value, advertiser, candidateName)) continue;
    if (isInfluencerMagaluLogo(value) && isProductSpecificMagalu(row)) {
      diagnostics.push("imagem OG ignorada: logo_influ_magalu é institucional, não foto de produto");
      continue;
    }
    const valid = await validateRaster(value, fetch, diagnostics);
    if (valid) return valid;
  }
  return "";
}

// 1) O link é montado a partir da origem da própria linha: nunca procura post vizinho.
function exactTelegramUrl(row) {
  const source = [row.origem_chave, row.texto_bruto, row.telegram_url, row.post_url, row.url_post, row.url_origem].filter(Boolean).join("\n");
  const m = source.match(/(?:https?:\/\/)?t\.me\/([a-z0-9_]{5,32})\/(\d+)/i)
    || source.match(/@([a-z0-9_]{5,32})\/(\d+)/i);
  return m ? "https://t.me/" + m[1].toLowerCase() + "/" + m[2] : "";
}
function normalizedOfferUrl(value) {
  try {
    const url = new URL(String(value || ""));
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    return url.toString();
  } catch { return ""; }
}
function matchingQueueRow(row, queueRows = []) {
  const origin = String(row?.origem_chave || "").trim().toLowerCase();
  const byOrigin = origin ? queueRows.filter(item => String(item?.origem_chave || "").trim().toLowerCase() === origin) : [];
  if (byOrigin.length) return byOrigin.find(item => exactTelegramUrl(item)) || byOrigin[0];
  const url = normalizedOfferUrl(row?.link_afiliado || row?.url_afiliado || row?.url_destino);
  const byUrl = url ? queueRows.filter(item => [item?.url_afiliado, item?.url_original].some(value => normalizedOfferUrl(value) === url)) : [];
  if (byUrl.length) return byUrl.find(item => exactTelegramUrl(item)) || byUrl[0];
  const title = norm(row?.titulo || row?.nome_promocao || "");
  if (!title) return null;
  const sameTitle = queueRows.filter(item => norm(item?.titulo || "") === title
    && (!row?.anunciante || !item?.anunciante || sameAdvertiser(row.anunciante, item.anunciante)));
  return sameTitle.length === 1 ? sameTitle[0] : sameTitle.find(item => exactTelegramUrl(item)) || null;
}
function htmlAttribute(tag, name) {
  const match = String(tag || "").match(new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : "";
}
function telegramPhoto(html, page) {
  for (const tag of String(html || "").match(/<a\b[^>]*>/gi) || []) {
    const cls = htmlAttribute(tag, "class");
    if (!/(?:^|\s)tgme_widget_message_photo_wrap(?:\s|$)/i.test(cls)) continue;
    const style = decode(htmlAttribute(tag, "style"));
    const m = style.match(/background-image\s*:\s*url\(\s*(?:([\"'])(.*?)\1|([^)]*?))\s*\)/i);
    const u = safeUrl((m?.[2] || m?.[3] || "").trim(), page);
    if (u) return u.href;
  }
  return "";
}
async function fromTelegram(row, diagnostics = []) {
  const post = exactTelegramUrl(row);
  if (!post) { diagnostics.push("telegram: referência Telegram @canal/id ausente"); return ""; }
  try {
    const r = await get(post + "?embed=1", {
      headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0 (compatible; DEABOffersBot/1.0)" },
      redirect: "follow"
    }, 8000);
    if (r.status !== 200) { diagnostics.push("telegram: embed HTTP " + r.status); return ""; }
    if (!/html/i.test(r.headers.get("content-type") || "")) { diagnostics.push("telegram: resposta não HTML"); return ""; }
    const page = r.url || post;
    const html = (await r.text()).slice(0, 900000);
    const candidate = telegramPhoto(html, page);
    if (!candidate) { diagnostics.push("telegram: embed não contém tgme_widget_message_photo_wrap"); return ""; }
    const tituloGenerico = genericOfferTitle(row?.titulo || row?.nome_promocao || "");
    const campanhaMalwee = /malwee/i.test(row?.anunciante || row?.loja || "") && tituloGenerico;
    if (campanhaMalwee) {
      diagnostics.push("telegram: campanha Malwee genérica não usa foto do post; prioriza banner oficial Lomadee/logo");
      return "";
    }
    if (tituloGenerico && isKnownProductPhoto(candidate)) {
      diagnostics.push("telegram: foto de produto isolada rejeitada para campanha/cupom genérico");
      return "";
    }
    const image = imageCompatibleForAdvertiser(candidate, row.anunciante || row.loja)
      ? await validateRaster(candidate, fetch, diagnostics) : "";
    diagnostics.push(image ? "telegram: foto raster do post exato validada" : "telegram: CDN recusou HEAD/GET, MIME raster não confirmado ou domínio incompatível");
    return image;
  } catch (error) {
    diagnostics.push("telegram: " + (error?.message || "falha de rede/timeout"));
    return "";
  }
}

// 2) API Lomadee: anunciante e banner somente por associação nominal exata.
async function lomadeePages(resource, extra = {}) {
  const rows = [];
  for (let page = 1; page <= 200; page++) {
    const u = new URL("https://api.lomadee.com.br" + resource);
    u.searchParams.set("page", String(page));
    u.searchParams.set("limit", "20");
    for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, String(v));
    const r = await get(u, { headers: { "x-api-key": LOMADEE_KEY, Accept: "application/json" } }, 15000);
    if (!r.ok) throw new Error("Lomadee " + resource + " HTTP " + r.status);
    const data = await r.json();
    const pageRows = Array.isArray(data.data) ? data.data : [];
    rows.push(...pageRows);
    const total = Number(data.pagination?.totalPages || data.meta?.totalPages || 0);
    if ((total && page >= total) || (!total && pageRows.length < 20)) break;
  }
  return rows;
}
async function loadLomadee() {
  let brands = [], campaigns = [];
  try { brands = JSON.parse(await fs.readFile(path.join(ROOT, "data/lojas-lomadee.json"), "utf8")).marcas || []; } catch {}
  try { campaigns = JSON.parse(await fs.readFile(path.join(ROOT, "data/ofertas-lomadee.json"), "utf8")).ofertas || []; } catch {}
  if (LOMADEE_KEY) {
    try { brands = await lomadeePages("/affiliate/brands"); } catch (e) { console.warn("[Lomadee] marcas:", e.message); }
    try { campaigns = await lomadeePages("/affiliate/campaigns", { types: "Offer", status: "onTime" }); } catch (e) { console.warn("[Lomadee] campanhas:", e.message); }
  }
  return { brands, campaigns };
}
function advertiserNames(item) {
  return [item?.advertiser, item?.brand, item?.merchant, item?.store, item?.advertiserName, item?.brandName]
    .map(x => typeof x === "string" ? x : x?.name || x?.title || x?.nome || "").filter(Boolean);
}
function imageFields(value, output = [], depth = 0) {
  if (!value || typeof value !== "object" || depth > 5) return output;
  if (Array.isArray(value)) { for (const x of value) imageFields(x, output, depth + 1); return output; }
  for (const [key, item] of Object.entries(value)) {
    if (/^(?:banner|banners|bannerurl|banner_url|image|images|imageurl|image_url|thumbnail|thumbnails|thumbnailurl|thumbnail_url|logo|logo_url|creative)$/i.test(key)) {
      if (typeof item === "string") output.push(item);
      else if (Array.isArray(item)) output.push(...item.filter(x => typeof x === "string"));
      else if (item?.url || item?.src) output.push(item.url || item.src);
    }
    if (item && typeof item === "object") imageFields(item, output, depth + 1);
  }
  return [...new Set(output)];
}
function domainForAdvertiser(value) {
  const n = norm(value);
  const aliases = [
    [/^(magazine luiza|magalu)$/, "magazineluiza.com.br"],
    [/^carrefour$/, "carrefour.com.br"],
    [/^(dl comercio|dl comercio e industria de produtos eletronicos lt|dl comercio e industria de produtos eletronicos ltda|xiaomi|mi brasil)$/, "mi.com"],
    [/^moto br$/, "motobr.com.br"],
    [/^gazin$/, "gazin.com.br"],
    [/^mobly$/, "mobly.com.br"],
    [/^malwee$/, "malwee.com.br"]
  ];
  for (const [pattern, domain] of aliases) if (pattern.test(n)) return domain;
  return "";
}
function hostOf(value) {
  try {
    const raw = String(value || "");
    return new URL(raw.startsWith("http") ? raw : "https://" + raw).hostname.toLowerCase().replace(/^www\./, "");
  } catch { return ""; }
}
function imageCompatibleForAdvertiser(value, advertiser, candidateName = "") {
  if (norm(advertiser) !== "moto br") return true;
  return !/motorola/i.test([String(value || ""), hostOf(value), String(candidateName || "")].join(" "));
}
function localLogoSlug(advertiser) {
  const name = norm(advertiser);
  if (/^(dl comercio|dl comercio e industria de produtos eletronicos lt|dl comercio e industria de produtos eletronicos ltda|xiaomi|mi brasil)$/.test(name)) return "xiaomi";
  if (name === "moto br") return "motobr";
  if (name === "gazin") return "gazin";
  if (name === "mobly") return "mobly";
  return "";
}
async function localStoreLogo(advertiser, root = ROOT) {
  const ogPath = storeLogoPath(advertiser);
  if (ogPath) {
    const filename = path.basename(ogPath.split("?")[0]);
    try {
      const stat = await fs.stat(path.join(root, "assets", "img", "logos-og", filename));
      if (stat.isFile() && stat.size > 0) return storeLogoUrl(advertiser);
    } catch { /* mantém o fallback local legado para ambientes sem o arquivo OG */ }
  }
  const slug = localLogoSlug(advertiser);
  if (!slug) return "";
  for (const extension of ["png", "jpg", "webp"]) {
    const file = path.join(root, "assets", "img", "logos", slug + "." + extension);
    try {
      const stat = await fs.stat(file);
      if (stat.isFile() && stat.size > 0) {
        return "https://ofertasincriveis.deab.com.br/assets/img/logos/" + slug + "." + extension;
      }
    } catch { /* tenta a próxima extensão raster */ }
  }
  return "";
}
function normalizeAdvertiserKey(value) {
  return norm(value).replace(/\s+/g, "-");
}
function manualStoreLogo(advertiser, logos = []) {
  const key = normalizeAdvertiserKey(advertiser);
  const match = (Array.isArray(logos) ? logos : []).find(row =>
    String(row?.anunciante_chave || "") === key
    || normalizeAdvertiserKey(row?.anunciante_nome) === key
    || sameAdvertiser(row?.anunciante_nome, advertiser)
  );
  const url = safeUrl(match?.logo_url);
  if (!url || url.protocol !== "https:"
    || url.href === FALLBACK
    || /placeholder|no[-_]?image|image[-_]?not[-_]?available|unavailable|favicon|google[.]com\/s2\/favicons|[.]svg(?:$|[?#])/i.test(url.href)
    || !imageCompatibleForAdvertiser(url.href, advertiser)) return "";
  return url.href;
}
function brandFor(row, lomadee, dest = null) {
  const wantedName = norm(row.anunciante || row.loja);
  const wantedDomain = domainForAdvertiser(row.anunciante || row.loja) || hostOf(dest?.url);
  return lomadee.brands.find(b => {
    const name = norm(b.name || b.title || b.nome || "");
    const domain = hostOf(b.site || b.url || b.website || b.domain || "");
    return (wantedName && name === wantedName) || (wantedDomain && domain === wantedDomain);
  }) || null;
}
function campaignMatchesBrand(campaign, brand, row) {
  const campaignOrg = String(campaign?.organizationId || campaign?.organization_id || "").trim();
  const brandOrg = String(brand?.id || brand?.organizationId || brand?.organization_id || "").trim();
  if (campaignOrg && brandOrg && campaignOrg === brandOrg) return true;
  const wanted = norm(row.anunciante || row.loja);
  const names = advertiserNames(campaign);
  const nameMatch = names.some(name => norm(name) === wanted);
  const domain = domainForAdvertiser(row.anunciante || row.loja);
  const campaignDomain = hostOf(campaign.site || campaign.url || campaign.website || campaign.domain || "");
  return nameMatch || Boolean(domain && campaignDomain === domain);
}
function campaignMatchesOffer(campaign, row) {
  const explicitId = String(row?.lomadee_offer_id || row?.offer_id || row?.offerId || row?.id_oferta_lomadee || "").trim();
  if (explicitId) return String(campaign?.id || "").trim() === explicitId;
  const title = norm(cleanTitle(row?.titulo || row?.nome_promocao || ""));
  if (!title) return false;
  return [campaign?.name, campaign?.title, campaign?.offerName]
    .filter(Boolean).some(value => norm(cleanTitle(value)) === title);
}
function isXiaomiAdvertiser(value) {
  return /dl comercio|xiaomi|mi brasil/.test(norm(value));
}
function shouldUseLomadeeBanner(row, productSpecific = isProductSpecificOffer(row)) {
  return !productSpecific && !isXiaomiAdvertiser(row?.anunciante || row?.loja || "");
}
function isLomadeeCampaignImageMismatch(row, lomadee) {
  const current = String(row?.imagem_url || "");
  if (!/^https:\/\/cdn\.lomadee\.com\.br\/offer\//i.test(current)) return false;
  const brand = brandFor(row, lomadee);
  const exactCampaigns = (lomadee?.campaigns || []).filter(campaign =>
    campaignMatchesBrand(campaign, brand, row) && campaignMatchesOffer(campaign, row));
  const allowed = new Set(exactCampaigns.flatMap(campaign => imageFields(campaign)));
  return !allowed.has(current);
}
async function fromLomadee(row, lomadee, diagnostics = [], usedBanners = null) {
  const brand = brandFor(row, lomadee);
  const candidates = [];
  for (const campaign of lomadee.campaigns) {
    const campaignLabel = [campaign.name, campaign.title, campaign.advertiserName, campaign.brandName, ...advertiserNames(campaign)].filter(Boolean).join(" ");
    if (!imageCompatibleForAdvertiser("", row.anunciante || row.loja, campaignLabel)) continue;
    if (campaignMatchesBrand(campaign, brand, row) && campaignMatchesOffer(campaign, row)) candidates.push(...imageFields(campaign));
  }
  const priority = value => /350x350|250x250|300x250/i.test(value) ? 0 : /750x1351|300x600/i.test(value) ? 1 : 2;
  const uniqueCandidates = [...new Set(candidates)];
  uniqueCandidates.sort((a, b) => priority(a) - priority(b));
  const image = await firstValid(uniqueCandidates, row.anunciante || row.loja);
  diagnostics.push(image ? "lomadee: banner validado dentro da campanha exata por offer_id/título; sem mistura entre campanhas do mesmo anunciante"
    : (brand ? "lomadee: campanha exata sem banner raster válido; campanhas irmãs não foram reutilizadas"
      : "lomadee: anunciante não localizado por nome/domínio/organizationId confirmado"));
  return image;
}

// 3) Imagem real pelo título: destaques, índice, blocos e ofertas Supabase.
function imageOf(row) {
  return String(row?.imagem_url || row?.imagem || row?.image_url || row?.image || row?.picture || "").trim();
}
function scoreProduct(item, title, advertiser, rowMeta = {}) {
  const wantedTitle = cleanTitle(title);
  const candidateTitle = cleanTitle(item.titulo || item.title || item.nome);
  if (!wantedTitle || !candidateTitle || genericOfferTitle(title)) return 0;
  const store = String(item.anunciante || item.loja || item.merchant || item.advertiser || item.dominio || item.domain || "");
  const sameStore = sameAdvertiser(store, advertiser);
  const wantedCategory = productCategory(wantedTitle, rowMeta.categoria || rowMeta.category);
  const candidateCategory = productCategory(candidateTitle, item.categoria || item.category);
  const wantedBrand = brandIdentity({ marca: rowMeta.marca || rowMeta.brand, anunciante: advertiser }, wantedTitle);
  const candidateBrand = brandIdentity({ marca: item.marca || item.brand, anunciante: store }, candidateTitle);
  const wantedModel = modelSignature(wantedTitle);
  const candidateModel = modelSignature(candidateTitle);
  if (sameStore && norm(wantedTitle) === norm(candidateTitle)) {
    if (!wantedCategory || !candidateCategory || wantedCategory !== candidateCategory) return 0;
    if (wantedBrand && candidateBrand && wantedBrand !== candidateBrand) return 0;
    return 1;
  }
  if (!wantedBrand || wantedBrand !== candidateBrand || !wantedModel || wantedModel !== candidateModel
    || !wantedCategory || !candidateCategory || wantedCategory !== candidateCategory) return 0;
  // Match interlojas somente quando marca, modelo/versão e categoria são idênticos.
  return 1;
}
async function catalogProducts() {
  const all = [];
  const add = data => {
    if (Array.isArray(data)) all.push(...data.filter(x => x && typeof x === "object"));
    else if (Array.isArray(data?.itens)) all.push(...data.itens);
    else if (Array.isArray(data?.produtos)) all.push(...data.produtos);
  };
  for (const file of ["data/destaques.json", "data/indice-busca.json"]) {
    try {
      const data = JSON.parse(await fs.readFile(path.join(ROOT, file), "utf8"));
      if (file.endsWith("indice-busca.json") && Array.isArray(data.campos) && Array.isArray(data.itens)) {
        const ix = Object.fromEntries(data.campos.map((field, i) => [field, i]));
        const dict = data.dicionarios || {};
        for (const row of data.itens) {
          if (!Array.isArray(row)) { all.push(row); continue; }
          all.push({
            id: row[ix.id], titulo: row[ix.titulo],
            anunciante: dict.anunciantes?.[row[ix.anunciante]] || "",
            marca: dict.marcas?.[row[ix.marca]] || "",
            bloco: dict.blocos?.[row[ix.bloco]] || ""
          });
        }
      } else add(data);
    } catch (e) { if (e.code !== "ENOENT") console.warn("[Catálogo]", file, e.message); }
  }
  try {
    const dir = path.join(ROOT, "data/blocos");
    const names = (await fs.readdir(dir)).filter(x => /^bloco-.*\.json$/i.test(x)).sort();
    for (const name of names) {
      try { add(JSON.parse(await fs.readFile(path.join(dir, name), "utf8"))); }
      catch (e) { console.warn("[Catálogo] bloco", name, e.message); }
    }
  } catch {}
  return all;
}
async function fromCatalog(row, products, offers, diagnostics = []) {
  const title = cleanTitle(row.titulo || row.nome_promocao);
  if (genericOfferTitle(title)) {
    diagnostics.push("catalog_product: bloqueado por título genérico de cupom/campanha/outlet/categoria");
    return "";
  }
  const advertiser = row.anunciante || row.loja || row.nome_anunciante || "";
  const origin = String(row.origem_chave || "").trim().toLowerCase();
  const ranked = [...products, ...offers]
    .filter(item => !(origin && String(item?.origem_chave || "").trim().toLowerCase() === origin)
      && !(row.id && String(item?.id || "") === String(row.id)))
    .map(item => ({ item, score: scoreProduct(item, title, advertiser, row) }))
    .filter(x => x.score >= 0.99 && imageOf(x.item))
    .sort((a, b) => b.score - a.score);
  diagnostics.push("catalog_product: " + ranked.length + " candidato(s) com marca + modelo/versão + categoria compatíveis");
  for (const item of ranked.slice(0, 10)) {
    if (!imageCompatibleForAdvertiser(imageOf(item.item), advertiser,
      [item.item.anunciante, item.item.loja, item.item.merchant, item.item.advertiser].filter(Boolean).join(" "))) continue;
    const valid = await validateRaster(imageOf(item.item), fetch, diagnostics);
    if (valid) return valid;
  }
  if (!ranked.length) diagnostics.push("catalog_product: nenhum match estrito; candidatos de outra versão/categoria ou da própria oferta foram rejeitados");
  else diagnostics.push("catalog_product: candidatos não passaram na validação raster");
  return "";
}

// 4) Página final do link afiliado e logo do domínio confirmado.
async function destination(row, diagnostics = []) {
  const value = row.link_afiliado || row.url_afiliado || row.url_original || row.url_destino || "";
  const start = safeUrl(value);
  if (!start) { diagnostics.push("destino: URL ausente ou esquema/host inseguro"); return null; }
  try {
    const r = await get(start.href, {
      headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": "Mozilla/5.0 (compatible; DEABOffersBot/1.0)" },
      redirect: "follow"
    }, 8000);
    const final = safeUrl(r.url || start.href);
    if (!r.ok) diagnostics.push("destino: redirect HTTP " + r.status);
    if (!final) { diagnostics.push("destino: URL final rejeitada"); return null; }
    if (r.status !== 200 || !/html/i.test(r.headers.get("content-type") || "")) {
      diagnostics.push("destino: página final sem HTML (HTTP " + r.status + ")");
      return { url: final.href, html: "" };
    }
    diagnostics.push("destino: redirect concluído para " + hostOf(final.href));
    return { url: final.href, html: (await r.text()).slice(0, 1400000) };
  } catch (error) {
    diagnostics.push("destino: " + (error?.message || "falha de redirect/timeout"));
    return null;
  }
}
function destinationProductMatches(dest, row) {
  const url = String(dest?.url || "");
  if (/(?:\/colecao(?:es)?\/|\/categoria\/|\/category\/|\/busca\/|\/search\/|\/outlet\/|\/departamento\/)/i.test(url)) return false;
  const expectedModel = modelSignature(row?.titulo || "");
  const html = String(dest?.html || "");
  const titles = [];
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const key = (tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
    if (!/^(?:og:title|twitter:title)$/i.test(key)) continue;
    const content = (tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
    if (content) titles.push(content);
  }
  const titleTag = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
  if (titleTag) titles.push(titleTag);
  let pathText = "";
  try { pathText = new URL(url).pathname.replace(/[-_/]+/g, " "); } catch {}
  const candidates = [...titles, pathText].filter(Boolean);
  if (expectedModel) return candidates.some(value => modelSignature(value) === expectedModel);
  const wanted = tokens(cleanTitle(row?.titulo || "")).filter(word => word.length > 2);
  if (wanted.length < 2) return false;
  const wantedCategory = productCategory(row?.titulo || "", row?.categoria || "");
  return candidates.some(value => {
    const pageTokens = tokens(value);
    const common = wanted.filter(word => pageTokens.includes(word)).length;
    const pageCategory = productCategory(value);
    if (wantedCategory && pageCategory && wantedCategory !== pageCategory) return false;
    return common >= Math.min(2, wanted.length);
  });
}
async function fromDestination(dest, advertiser = "", row = null, diagnostics = []) {
  if (!dest?.html) return "";
  if (row && isProductSpecificOffer(row) && !destinationProductMatches(dest, row)) {
    diagnostics.push("destination_page: rejeitada porque URL é coleção/categoria ou título não confirma produto e categoria");
    return "";
  }
  return firstValid(imageCandidates(dest.html, dest.url), advertiser, "", row, diagnostics);
}
async function officialLogo(row, lomadee, dest, diagnostics = []) {
  const brand = brandFor(row, lomadee, dest);
  const advertiser = row.anunciante || row.loja || "";
  const brandName = brand ? String(brand.name || brand.title || brand.nome || "") : "";
  if (brand) {
    const apiLogo = await firstValid(imageFields(brand), advertiser, brandName);
    if (apiLogo) return apiLogo;
  }
  const host = brand ? String(brand.site || brand.url || brand.website || brand.domain || "") : "";
  const knownDomain = domainForAdvertiser(advertiser);
  const brandHostAllowed = imageCompatibleForAdvertiser(host, advertiser, brandName);
  const destAllowed = imageCompatibleForAdvertiser(dest?.url, advertiser);
  const confirmed = (brandHostAllowed ? safeUrl(host.startsWith("http") ? host : "https://" + host) : null)
    || (knownDomain ? safeUrl("https://" + knownDomain) : null)
    || (destAllowed && dest?.url ? safeUrl(dest.url) : null);
  if (!confirmed) return "";
  const home = confirmed.origin + "/";
  try {
    const r = await get(home, {
      headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": "Mozilla/5.0 (compatible; DEABOffersBot/1.0)" },
      redirect: "follow"
    }, 8000);
    if (r.status !== 200 || !/html/i.test(r.headers.get("content-type") || "")) {
      diagnostics.push("official_store_logo: página da loja HTTP " + r.status + " ou MIME não HTML");
      return "";
    }
    const page = r.url || home, html = (await r.text()).slice(0, 900000), candidates = [];
    for (const tag of html.match(/<(?:img|source)\b[^>]*>/gi) || []) {
      const attrs = (tag.match(/\b(?:alt|class|id|src|data-src|srcset)\s*=\s*["'][^"']*["']/gi) || []).join(" ");
      if (!/(?:logo|brand|marca)/i.test(attrs)) continue;
      const src = (tag.match(/\b(?:src|data-src)\s*=\s*["']([^"']+)["']/i) || [])[1];
      const srcset = (tag.match(/\bsrcset\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
      for (const raw of [src, ...srcset.split(",").map(x => x.trim().split(/\s+/)[0])].filter(Boolean)) {
        const u = safeUrl(decode(raw), page);
        if (u && !genericImage(u.href) && imageCompatibleForAdvertiser(u.href, advertiser, attrs)) candidates.push(u.href);
      }
    }
    const image = await firstValid(candidates, advertiser, brandName);
    diagnostics.push(image ? "official_store_logo: logo raster localizado" : "official_store_logo: página acessível, mas nenhum logo raster válido");
    return image;
  } catch (error) {
    diagnostics.push("official_store_logo: " + (error?.message || "falha de rede/timeout"));
    return "";
  }
}

function authHeaders(extra = {}) {
  return { apikey: KEY, Authorization: "Bearer " + KEY, Accept: "application/json",
    "Accept-Profile": "afiliados", "Content-Profile": "afiliados", ...extra };
}
async function readTable(table) {
  const rows = [];
  for (let offset = 0; offset < 1000000; offset += 1000) {
    const u = new URL(BASE + "/rest/v1/" + table);
    u.searchParams.set("select", "*");
    u.searchParams.set("order", table === "lojas_logos" ? "anunciante_chave.asc" : "id.asc");
    u.searchParams.set("limit", "1000");
    const r = await get(u, { headers: authHeaders({ Range: offset + "-" + (offset + 999) }) }, 15000);
    if (!r.ok) throw new Error("Supabase " + table + " HTTP " + r.status + ": " + (await r.text()).slice(0, 240));
    const page = await r.json();
    if (!Array.isArray(page) || !page.length) break;
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}
function needsReview(row) {
  return [row.revisar_imagem, row.revisao_imagem, row.imagem_revisar, row.force_image_recheck, row.revisar_foto]
    .some(v => v === true || /^(?:true|1|sim)$/i.test(String(v || "")));
}
function forceTarget(row) {
  const name = norm(row.anunciante || row.loja);
  const image = String(row.imagem_url || "");
  return name === "moto br" && /motorola/i.test(image);
}
function isCatalogImageMismatch(row, products = []) {
  const old = imageOf(row);
  if (!old) return false;
  const candidates = products.filter(item => imageOf(item) === old);
  if (!candidates.length) return false;
  return !candidates.some(item => scoreProduct(item, row.titulo || "", row.anunciante || row.loja || "", row) > 0);
}
function isGenericCampaignPageImage(row, image) {
  return genericOfferTitle(row?.titulo || row?.nome_promocao || "")
    && (/vtexassets\.com\/assets\/vtex\.file-manager-graphql\/images\//i.test(String(image || "")) || isKnownProductPhoto(image));
}
function isKnownProductPhoto(value) {
  const u = safeUrl(value);
  if (!u || genericImage(u.href)) return false;
  const host = u.hostname.toLowerCase(), pathname = u.pathname.toLowerCase();
  if (!/\.(?:jpe?g|png|webp|avif)$/i.test(pathname) || /(?:logo|favicon|brand|marca)/i.test(pathname)) return false;
  return host === "a-static.mlcdn.com.br" || host.endsWith(".a-static.mlcdn.com.br")
    || ((host.endsWith(".vtexassets.com") || host.endsWith(".vteximg.com.br")) && /\/arquivos\/ids\/\d+\//i.test(pathname));
}
function isCuratedPhotoMisclassified(row, curated = []) {
  const current = imageOf(row);
  if (!isKnownProductPhoto(current)) return false;
  return curatedMatches(row, curated).some(item => item?.imagem_url === current && /^(?:logo_anunciante|logo_deab)$/i.test(String(item?.imagem_tipo || "")));
}
function shouldRecheckManualStoreLogo(row, logos = [], curated = []) {
  const advertiser = row?.anunciante || row?.loja || row?.nome_anunciante || "";
  const configured = manualStoreLogo(advertiser, logos), current = String(row?.imagem_url || "");
  const marked = /^(?:logo_anunciante|manual_store_logo)$/i.test(String(row?.imagem_origem || row?.imagem_tipo || ""));
  const curatedLogo = curatedMatches(row, curated).some(item => String(item?.imagem_url || "") === current && /^(?:logo_anunciante|logo_deab)$/i.test(String(item?.imagem_tipo || "")));
  return isProductSpecificOffer(row) && (marked || Boolean(configured && current === configured) || (curatedLogo && genericImage(current)));
}
function queueImageMetadata(stage, framing = "contain", image = "") {
  const originByStage = {
    lomadee_api_banner: "capa_vitrine",
    catalog_product: "pagina_oferta",
    destination_page: "pagina_oferta",
    manual_store_logo: "logo_anunciante",
    official_store_logo: "logo_anunciante",
    local_store_logo: "logo_anunciante",
    deab_fallback: "logo_deab",
    telegram_post: "telegram_post"
  };
  const candidateOrigin = originByStage[stage] || "nenhuma";
  const candidateFraming = framing;
  return {
    imagem_origem: QUEUE_IMAGE_ORIGIN_SET.has(candidateOrigin) ? candidateOrigin : "nenhuma",
    enquadramento_imagem: ["manual_store_logo", "official_store_logo", "local_store_logo", "deab_fallback", "lomadee_api_banner", "telegram_post"].includes(stage)
      || isInfluencerMagaluLogo(image) ? "contain"
        : (QUEUE_IMAGE_FRAMING_SET.has(candidateFraming) ? candidateFraming : "contain")
  };
}
function curatedImageType(stage) {
  if (stage === "telegram_post") return "telegram_post";
  if (["manual_store_logo", "official_store_logo", "local_store_logo"].includes(stage)) return "logo_anunciante";
  if (stage === "deab_fallback") return "logo_deab";
  return "promocao";
}
function curatedMatches(row, curated = []) {
  const origin = String(row?.origem_chave || "").trim().toLowerCase();
  if (origin) return curated.filter(item => String(item?.origem_chave || "").trim().toLowerCase() === origin);
  const normalizeUrl = value => {
    try { const u = new URL(String(value || "")); u.hash = ""; u.hostname = u.hostname.toLowerCase(); u.pathname = u.pathname.replace(/\/+$/, "") || "/"; return u.toString(); }
    catch { return ""; }
  };
  const url = normalizeUrl(row?.link_afiliado || row?.url_afiliado || row?.url_destino);
  return url ? curated.filter(item => normalizeUrl(item?.url_destino) === url) : [];
}
function curatedImageMetadata(stage, image, currentFraming = "") {
  const logoStage = ["manual_store_logo", "official_store_logo", "local_store_logo", "deab_fallback"].includes(stage)
    || isInfluencerMagaluLogo(image);
  return {
    imagem_tipo: curatedImageType(stage),
    enquadramento_imagem: logoStage || stage === "lomadee_api_banner" || stage === "telegram_post" ? "contain"
      : (QUEUE_IMAGE_FRAMING_SET.has(currentFraming) ? currentFraming : "contain")
  };
}
function canMirrorCuratedImage(curatedRow, image, stage, advertiser = "") {
  const desired = curatedImageMetadata(stage, image, curatedRow?.enquadramento_imagem);
  const desiredType = desired.imagem_tipo;
  const currentType = String(curatedRow?.imagem_tipo || "");
  const currentUrl = String(curatedRow?.imagem_url || "");
  if (currentUrl === String(image || "")) {
    return currentType !== desiredType || String(curatedRow?.enquadramento_imagem || "") !== desired.enquadramento_imagem;
  }
  if (isTelegramCdnUrl(currentUrl) && !isTelegramCdnUrl(image)) return false;
  const looksGeneric = genericImage(currentUrl);
  if (looksGeneric && currentType === "logo_anunciante" && stage === "manual_store_logo") return true;
  const oldStage = looksGeneric && currentType === "logo_anunciante" ? "manual_store_logo"
    : looksGeneric && currentType === "logo_deab" ? "deab_fallback"
    : currentType === "telegram_post" ? "telegram_post" : "";
  return canReplaceImage(currentUrl, image, stage, advertiser, { ...curatedRow, __oldImageStage: oldStage });
}
async function updateCuratedImage(curatedRow, image, stage, options = {}) {
  const baseUrl = String(options.baseUrl ?? BASE).replace(/\/+$/, "");
  const apiKey = String(options.apiKey ?? KEY).trim();
  if (!baseUrl || !apiKey) throw new Error("Supabase indisponível para espelhar ofertas_curadas.");
  const u = new URL(baseUrl + "/rest/v1/ofertas_curadas");
  u.searchParams.set("id", "eq." + curatedRow.id);
  u.searchParams.set("imagem_url", curatedRow.imagem_url ? "eq." + curatedRow.imagem_url : "is.null");
  u.searchParams.set("imagem_tipo", curatedRow.imagem_tipo ? "eq." + curatedRow.imagem_tipo : "is.null");
  u.searchParams.set("enquadramento_imagem", curatedRow.enquadramento_imagem ? "eq." + curatedRow.enquadramento_imagem : "is.null");
  const fetchImpl = options.fetchImpl || fetch;
  const r = await fetchImpl(u.toString(), {
    method: "PATCH",
    headers: { apikey: apiKey, Authorization: "Bearer " + apiKey, Accept: "application/json",
      "Accept-Profile": "afiliados", "Content-Profile": "afiliados",
      "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ imagem_url: image, ...curatedImageMetadata(stage, image, curatedRow.enquadramento_imagem) }),
    signal: AbortSignal.timeout(12000)
  });
  if (!r.ok) throw new Error("PATCH ofertas_curadas/" + curatedRow.id + " HTTP " + r.status);
}
async function preserveExistingStoreLogo(row, advertiser, diagnostics = [], fetchImpl = fetch) {
  const current = safeUrl(row?.imagem_url);
  if (!current || genericImage(current.href)) return "";
  const filename = current.pathname.split("/").pop().toLowerCase();
  const isColomboCdnLogo = /colombo/i.test(norm(advertiser))
    && current.hostname === "acdn-us.mitiendanube.com"
    && filename.startsWith("logo-")
    && [".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"].some(ext => filename.endsWith(ext));
  if (!isColomboCdnLogo) return "";
  const validated = await validateRaster(current.href, fetchImpl, diagnostics);
  if (validated) diagnostics.push("logo_existente: logo raster da própria Camisaria Colombo preservado; sem foto real ou logo manual substituta");
  return validated;
}
async function resolve(row, context) {
  const diagnostics = [];
  if (isTelegramCdnUrl(row?.imagem_url)) {
    const validTelegram = await validateTelegramCdnImage(row.imagem_url, fetch, diagnostics);
    if (validTelegram) return { url: row.imagem_url, stage: "telegram_post", reason: "Imagem Telegram existente validada e preservada.", diagnostics };
    diagnostics.push("telegram: imagem existente inválida; reavaliando fontes da oferta");
  }
  const telegramSource = exactTelegramUrl(row) ? row : (matchingQueueRow(row, context.queueRows) || row);
  if (telegramSource !== row && exactTelegramUrl(telegramSource)) diagnostics.push("telegram: referência @canal/id herdada da oferta correspondente em ofertas_fila");
  const productSpecificMagalu = isProductSpecificMagalu(row);
  const productSpecific = isProductSpecificOffer(row) || productSpecificMagalu;
  const advertiser = row.anunciante || row.loja || row.nome_anunciante || "";
  const dest = productSpecific ? await destination(row, diagnostics) : null;
  const page = productSpecific ? await fromDestination(dest, advertiser, row, diagnostics) : "";
  diagnostics.push(page ? "destination_page: imagem raster validada com confirmação de modelo/versão"
    : productSpecific ? "destination_page: sem imagem de produto com modelo confirmado ou página bloqueada"
      : "destination_page: ignorada para campanha/cupom genérico; evita OG de produto aleatório");
  if (page) return { url: page, stage: "destination_page", reason: "Imagem da página final com modelo/versão compatíveis.", diagnostics };
  if (productSpecificMagalu) {
    const telegram = await fromTelegram(telegramSource, diagnostics);
    if (telegram) return { url: telegram, stage: "telegram_post", reason: "Foto/banner raster do post Telegram exato.", diagnostics };
    const product = await fromCatalog(row, context.products, context.offers, diagnostics);
    if (product) return { url: product, stage: "catalog_product", reason: "Foto com marca, modelo/versão e categoria compatíveis.", diagnostics };
  } else if (productSpecific) {
    const product = await fromCatalog(row, context.products, context.offers, diagnostics);
    if (product) return { url: product, stage: "catalog_product", reason: "Foto com marca, modelo/versão e categoria compatíveis.", diagnostics };
    const telegram = await fromTelegram(telegramSource, diagnostics);
    if (telegram) return { url: telegram, stage: "telegram_post", reason: "Foto/banner raster do post Telegram exato.", diagnostics };
  } else {
    diagnostics.push("catalog_product: bloqueado porque a oferta é campanha/cupom genérico, sem modelo de produto");
    const telegram = await fromTelegram(telegramSource, diagnostics);
    if (telegram) return { url: telegram, stage: "telegram_post", reason: "Imagem do post Telegram exato para a campanha.", diagnostics };
  }
  const allowLomadeeBanner = shouldUseLomadeeBanner(row, productSpecific);
  if (!allowLomadeeBanner) {
    diagnostics.push(productSpecific
      ? "lomadee: banners de campanha ignorados em produto específico; sem foto real, preserva logo manual"
      : "lomadee: banner genérico Xiaomi ignorado para preservar o logo manual cadastrado");
  }
  const banner = allowLomadeeBanner
    ? await fromLomadee(row, context.lomadee, diagnostics, context.usedLomadeeBanners)
    : "";
  if (banner) return { url: banner, stage: "lomadee_api_banner", reason: "Banner oficial do mediaKit da Lomadee, associado à campanha genérica.", diagnostics };
  const manualLogo = manualStoreLogo(advertiser, context.manualLogos);
  if (manualLogo) {
    diagnostics.push("manual_store_logo: logo cadastrada em afiliados.lojas_logos preservada como fallback");
    return { url: manualLogo, stage: "manual_store_logo", reason: "Logo manual da loja cadastrada no painel administrativo.", diagnostics };
  }
  const logo = await officialLogo(row, context.lomadee, dest, diagnostics);
  if (logo) return { url: logo, stage: "official_store_logo", reason: "Logo raster oficial de domínio confirmado.", diagnostics };
  const localLogo = await localStoreLogo(advertiser);
  if (localLogo) {
    diagnostics.push("local_store_logo: arquivo estático " + path.basename(localLogo) + " existe no repositório");
    return { url: localLogo, stage: "local_store_logo", reason: "Logo local da loja encontrado no repositório.", diagnostics };
  }
  const existingStoreLogo = await preserveExistingStoreLogo(row, advertiser, diagnostics);
  if (existingStoreLogo) return { url: existingStoreLogo, stage: "official_store_logo", reason: "Logo raster existente da própria loja preservada para evitar fallback DEAB.", diagnostics };
    diagnostics.push("deab_fallback: nenhuma fonte anterior forneceu imagem raster; conferir os diagnósticos acima");
  return { url: FALLBACK, stage: "deab_fallback", reason: diagnostics.join(" | "), diagnostics };
}
async function updateImage(table, row, image, stage = "") {
  const u = new URL(BASE + "/rest/v1/" + table);
  u.searchParams.set("id", "eq." + row.id);
  u.searchParams.set("imagem_url", row.imagem_url ? "eq." + row.imagem_url : "is.null");
  const payload = { imagem_url: image };
  if (table === "ofertas_fila") Object.assign(payload, queueImageMetadata(stage));
  const r = await get(u, {
    method: "PATCH",
    headers: authHeaders({ "Content-Type": "application/json", Prefer: "return=minimal" }),
    body: JSON.stringify(payload)
  }, 12000);
  if (!r.ok) throw new Error("PATCH " + table + "/" + row.id + " HTTP " + r.status + ": " + (await r.text()).slice(0, 200));
}
async function main() {
  if (!BASE || !KEY) throw new Error("Secrets SUPABASE_URL e SUPABASE_SERVICE_KEY são obrigatórios.");
  console.log("[Enriquecimento] force_recheck=" + FORCE + " dry_run=" + DRY_RUN);
  const [queue, offers, curated, manualLogos] = await Promise.all([
    readTable("ofertas_fila"), readTable("ofertas"), readTable("ofertas_curadas").catch(() => []),
    readTable("lojas_logos").catch(() => [])
  ]);
  const context = {
    queueRows: queue,
    lomadee: await loadLomadee(),
    products: await catalogProducts(),
    offers: [...offers, ...curated],
    curated,
    manualLogos,
    usedLomadeeBanners: new Map()
  };
  console.log("[Enriquecimento] fila=" + queue.length + " ofertas=" + offers.length + " curadas=" + curated.length + " catálogo=" + context.products.length);
  let processed = 0, updated = 0, mirrored = 0, mirrorSimulated = 0, skipped = 0, failed = 0;
  for (const [table, rows] of [["ofertas_fila", queue], ["ofertas", offers]]) {
    for (const row of rows) {
      const old = String(row.imagem_url || "");
      const review = needsReview(row), forced = FORCE && forceTarget(row);
      const telegramCdn = isTelegramCdnUrl(old);
      const telegramCdnValid = telegramCdn ? await validateTelegramCdnImage(old) : true;
      const manualSearch = shouldRecheckManualStoreLogo(row, context.manualLogos, context.curated);
      const catalogMismatch = isCatalogImageMismatch(row, context.products);
      const genericPageImage = isGenericCampaignPageImage(row, old);
      const lomadeeCampaignMismatch = isLomadeeCampaignImageMismatch(row, context.lomadee);
      const curatedTypeMismatch = table === "ofertas" && isCuratedPhotoMisclassified(row, context.curated);
      const imageRow = {
        ...row,
        ...(telegramCdn && !telegramCdnValid ? { __telegramCdnInvalid: true } : {}),
        ...(manualSearch ? { __manualStoreLogo: true } : {}),
        ...(catalogMismatch ? { __catalogImageMismatch: true } : {}),
        ...(genericPageImage ? { __genericCampaignImage: true } : {}),
        ...(lomadeeCampaignMismatch ? { __lomadeeCampaignMismatch: true } : {}),
        ...(curatedTypeMismatch ? { __curatedImageTypeMismatch: true } : {})
      };
      const priorityReview = row.imagem_origem === "telegram_post" || telegramCdn;
      const targetedReview = manualSearch || catalogMismatch || genericPageImage || lomadeeCampaignMismatch || curatedTypeMismatch;
      if (!review && !forced && !priorityReview && !targetedReview && telegramCdnValid
        && healthyExistingImage(old, row.anunciante || row.loja || row.nome_anunciante, imageRow)) { skipped++; continue; }
      processed++;
      try {
        const advertiser = row.anunciante || row.loja || row.nome_anunciante || "";
        const result = await resolve(row, context);
        const replace = canReplaceImage(old, result.url, result.stage, advertiser, imageRow);
        if (result.url !== old && replace && !DRY_RUN) {
          await updateImage(table, row, result.url, result.stage);
          updated++;
          if (table === "ofertas") {
            const targets = curatedMatches(row, context.curated)
              .filter(item => canMirrorCuratedImage({
                ...item, __catalogImageMismatch: imageRow.__catalogImageMismatch,
                __manualStoreLogo: imageRow.__manualStoreLogo, __genericCampaignImage: imageRow.__genericCampaignImage,
                __lomadeeCampaignMismatch: imageRow.__lomadeeCampaignMismatch,
                __curatedImageTypeMismatch: imageRow.__curatedImageTypeMismatch
              }, result.url, result.stage, advertiser));
            for (const curatedRow of targets) {
              await updateCuratedImage(curatedRow, result.url, result.stage);
              mirrored++;
            }
            result.diagnostics.push("espelhamento ofertas_curadas: " + targets.length + " linha(s) atualizada(s) por compare-and-swap");
          }
        } else if (result.url !== old && replace && DRY_RUN) {
          const mirrorCount = table === "ofertas"
            ? curatedMatches(row, context.curated).filter(item => canMirrorCuratedImage({
                ...item, __catalogImageMismatch: imageRow.__catalogImageMismatch,
                __manualStoreLogo: imageRow.__manualStoreLogo, __genericCampaignImage: imageRow.__genericCampaignImage,
                __curatedImageTypeMismatch: imageRow.__curatedImageTypeMismatch
              }, result.url, result.stage, advertiser)).length : 0;
          if (table === "ofertas") mirrorSimulated += mirrorCount;
          result.diagnostics.push("dry_run: alteração simulada sem PATCH; espelhamento ofertas_curadas previsto=" + mirrorCount);
        } else if (result.url === old && ["ofertas_fila", "ofertas"].includes(table)) {
          if (table === "ofertas_fila" && row.imagem_origem !== queueImageMetadata(result.stage).imagem_origem
            && ["destination_page", "catalog_product", "telegram_post", "lomadee_api_banner", "manual_store_logo"].includes(result.stage)) {
            if (!DRY_RUN) { await updateImage(table, row, old, result.stage); updated++; }
            result.diagnostics.push("imagem_origem: " + (DRY_RUN ? "correção simulada" : "corrigida") + " para " + queueImageMetadata(result.stage).imagem_origem);
          }
          if (table === "ofertas") {
            const metadataTargets = curatedMatches(row, context.curated)
              .filter(item => canMirrorCuratedImage({
                ...item, __catalogImageMismatch: imageRow.__catalogImageMismatch,
                __manualStoreLogo: imageRow.__manualStoreLogo, __genericCampaignImage: imageRow.__genericCampaignImage,
                __curatedImageTypeMismatch: imageRow.__curatedImageTypeMismatch
              }, result.url, result.stage, advertiser));
            for (const curatedRow of metadataTargets) {
              if (!DRY_RUN) await updateCuratedImage(curatedRow, result.url, result.stage);
              if (DRY_RUN) mirrorSimulated++; else mirrored++;
            }
            if (metadataTargets.length) result.diagnostics.push("imagem_tipo ofertas_curadas: " + (DRY_RUN ? "correção simulada" : "corrigido") + " em " + metadataTargets.length + " registro(s)");
          }
        } else if (result.url !== old && !replace) {
          result.diagnostics.push("não-regressão: imagem existente preservada por ter qualidade igual/superior");
        }
        console.log(JSON.stringify({
          tabela: table, id: row.id, anunciante: advertiser,
          titulo: String(row.titulo || "").slice(0, 120), imagem_antiga: old || null,
          etapa: result.stage, nova_url: replace ? result.url : old, motivo: result.reason,
          diagnosticos: result.diagnostics
        }));
      } catch (error) {
        failed++;
        console.log(JSON.stringify({
          tabela: table, id: row.id, anunciante: row.anunciante || row.loja || "",
          titulo: String(row.titulo || "").slice(0, 120), imagem_antiga: old || null,
          etapa: "falhou", nova_url: null, motivo: error?.message || "Erro desconhecido"
        }));
      }
      await wait(80);
    }
  }
  console.log("[Enriquecimento] resumo=" + JSON.stringify({
    processadas: processed, atualizadas: updated, ofertas_curadas_espelhadas: mirrored,
    espelhamentos_simulados: mirrorSimulated, ignoradas_validas: skipped, falhas: failed, dry_run: DRY_RUN
  }));
  if (failed) process.exitCode = 1;
}
export const __test = {
  genericImage, healthyExistingImage, imageQuality, canReplaceImage, genericOfferTitle,
  sameAdvertiser, scoreProduct, exactTelegramUrl, domainForAdvertiser,
  imageCompatibleForAdvertiser, isProductSpecificMagalu, isProductSpecificOffer, isProductSpecificTitle,
  isInfluencerMagaluLogo, cleanTitle, modelSignature, productCategory, brandIdentity,
  imageFields, campaignMatchesBrand, campaignMatchesOffer, isLomadeeCampaignImageMismatch, matchingQueueRow, fromLomadee, shouldUseLomadeeBanner,
  isCatalogImageMismatch, isGenericCampaignPageImage, isKnownProductPhoto, isCuratedPhotoMisclassified, destinationProductMatches,
  shouldRecheckManualStoreLogo, QUEUE_IMAGE_ORIGINS, QUEUE_IMAGE_FRAMINGS,
  queueImageMetadata, preserveExistingStoreLogo, curatedImageType, curatedImageMetadata, curatedMatches, canMirrorCuratedImage, updateCuratedImage,
  localLogoSlug, localStoreLogo, isTelegramCdnUrl, shouldProbeExistingImage,
  validateTelegramCdnImage, probeTelegramCdnImage, normalizeAdvertiserKey, manualStoreLogo,
  telegramPhoto, fromTelegram, fromCatalog, fromLomadee, resolve, genericOfferTitle
};
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error("[Enriquecimento] Falha fatal:", error?.stack || error); process.exitCode = 1; });
}
