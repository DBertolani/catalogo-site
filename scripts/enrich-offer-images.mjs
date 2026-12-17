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
function healthyExistingImage(value, advertiser = "", row = null) {
  const u = safeUrl(value);
  if (row?.__telegramCdnInvalid === true) return false;
  if (!u || u.protocol !== "https:" || genericImage(u.href)) return false;
  if (!imageCompatibleForAdvertiser(u.href, advertiser)) return false;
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
  if (!healthyExistingImage(oldUrl, advertiser, row)) return true;
  return imageQuality(nextUrl, nextStage) > imageQuality(oldUrl);
}
function genericOfferTitle(value) {
  return /(?:^|[^a-z0-9])(?:cupom|outlet|seleção|selecao|lista de|produtos pet|natal|oferta magalu|desconto no site|% off|até|ate|desconto|site todo|campanha)(?=$|[^a-z0-9])/i.test(String(value || ""));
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
    if (/^(?:banner|bannerurl|banner_url|image|imageurl|image_url|thumbnail|thumbnailurl|thumbnail_url|logo|logo_url|creative)$/i.test(key)) {
      if (typeof item === "string") output.push(item);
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
async function fromLomadee(row, lomadee, diagnostics = []) {
  const brand = brandFor(row, lomadee);
  const wantedDomain = domainForAdvertiser(row.anunciante || row.loja);
  const candidates = [];
  for (const campaign of lomadee.campaigns) {
    const campaignNames = advertiserNames(campaign);
    const campaignLabel = [campaign.name, campaign.title, campaign.advertiserName, campaign.brandName, ...campaignNames].filter(Boolean).join(" ");
    if (!imageCompatibleForAdvertiser("", row.anunciante || row.loja, campaignLabel)) continue;
    const namesMatch = campaignNames.some(name => norm(name) === norm(row.anunciante || row.loja));
    const campaignDomain = hostOf(campaign.site || campaign.url || campaign.website || campaign.domain || "");
    if (namesMatch || (wantedDomain && campaignDomain === wantedDomain)) candidates.push(...imageFields(campaign));
  }
  const image = await firstValid(candidates, row.anunciante || row.loja);
  diagnostics.push(image ? "lomadee: banner/campanha raster oficial validado"
    : (brand ? "lomadee: anunciante localizado por nome/domínio, mas sem banner raster válido"
      : "lomadee: anunciante não localizado por nome/domínio confirmado"));
  return image;
}

// 3) Imagem real pelo título: destaques, índice, blocos e ofertas Supabase.
function imageOf(row) {
  return String(row?.imagem_url || row?.imagem || row?.image_url || row?.image || row?.picture || "").trim();
}
function cleanTitle(value) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ")
    .replace(/^\s*(?:oferta|promoção|lançamento|cupom|outlet)\s*[:|-]?\s*/i, "")
    .replace(/\s+(?:por|a partir de)\s+R\$\s*[\d.,]+.*$/i, "").trim();
}
function scoreProduct(item, title, advertiser) {
  if (genericOfferTitle(title)) return 0;
  const a = tokens(title), b = tokens(item.titulo || item.title || item.nome);
  if (!a.length || !b.length) return 0;
  const store = String(item.anunciante || item.loja || item.merchant || item.advertiser || item.dominio || item.domain || "");
  if (!sameAdvertiser(store, advertiser)) return 0;
  const common = a.filter(word => b.includes(word)).length;
  return (common / a.length) * 0.75 + (common / b.length) * 0.2 + 0.05;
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
  const ranked = [...products, ...offers]
    .map(item => ({ item, score: scoreProduct(item, title, advertiser) }))
    .filter(x => x.score >= 0.65 && imageOf(x.item))
    .sort((a, b) => b.score - a.score);
  diagnostics.push("catalog_product: " + ranked.length + " candidato(s) com anunciante compatível");
  for (const item of ranked.slice(0, 10)) {
    if (!imageCompatibleForAdvertiser(imageOf(item.item), advertiser,
      [item.item.anunciante, item.item.loja, item.item.merchant, item.item.advertiser].filter(Boolean).join(" "))) continue;
    const valid = await validateRaster(imageOf(item.item), fetch, diagnostics);
    if (valid) return valid;
  }
  if (!ranked.length) diagnostics.push("catalog_product: nenhum candidato com loja correspondente; cross-store recusado");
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
async function fromDestination(dest, advertiser = "", row = null, diagnostics = []) {
  if (!dest?.html) return "";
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
  return (name === "moto br" && /motorola/i.test(image)) || name === "malwee";
}
async function resolve(row, context) {
  const diagnostics = [];
  const productSpecificMagalu = isProductSpecificMagalu(row);
  const dest = await destination(row, diagnostics);
  const page = await fromDestination(dest, row.anunciante || row.loja, productSpecificMagalu ? row : null, diagnostics);
  diagnostics.push(page ? "destination_page: imagem OG/Twitter/JSON-LD raster validada" : "destination_page: sem imagem de produto válida ou página bloqueada");
  if (page) return { url: page, stage: "destination_page", reason: "Imagem raster da página final do produto.", diagnostics };
  if (productSpecificMagalu) {
    const telegram = await fromTelegram(row, diagnostics);
    if (telegram) return { url: telegram, stage: "telegram_post", reason: "Foto/banner raster do post Telegram exato (após foto real da página e antes do catálogo).", diagnostics };
    const product = await fromCatalog(row, context.products, context.offers, diagnostics);
    if (product) return { url: product, stage: "catalog_product", reason: "Foto real do catálogo com anunciante compatível.", diagnostics };
  } else {
    const product = await fromCatalog(row, context.products, context.offers, diagnostics);
    if (product) return { url: product, stage: "catalog_product", reason: "Foto real do catálogo com anunciante compatível.", diagnostics };
    const telegram = await fromTelegram(row, diagnostics);
    if (telegram) return { url: telegram, stage: "telegram_post", reason: "Foto/banner raster do post Telegram exato.", diagnostics };
  }
  const banner = await fromLomadee(row, context.lomadee, diagnostics);
  if (banner) return { url: banner, stage: "lomadee_api_banner", reason: "Banner raster oficial da API Lomadee.", diagnostics };
  const logo = await officialLogo(row, context.lomadee, dest, diagnostics);
  if (logo) return { url: logo, stage: "official_store_logo", reason: "Logo raster oficial de domínio confirmado.", diagnostics };
  const manualLogo = manualStoreLogo(row.anunciante || row.loja, context.manualLogos);
  if (manualLogo) {
    diagnostics.push("manual_store_logo: logo cadastrada em afiliados.lojas_logos");
    return { url: manualLogo, stage: "manual_store_logo", reason: "Logo manual da loja cadastrada no painel administrativo.", diagnostics };
  }
  const localLogo = await localStoreLogo(row.anunciante || row.loja);
  if (localLogo) {
    diagnostics.push("local_store_logo: arquivo estático " + path.basename(localLogo) + " existe no repositório");
    return { url: localLogo, stage: "local_store_logo", reason: "Logo local da loja encontrado no repositório.", diagnostics };
  }
  diagnostics.push("deab_fallback: nenhuma fonte anterior forneceu imagem raster; conferir os diagnósticos acima");
  return { url: FALLBACK, stage: "deab_fallback", reason: diagnostics.join(" | "), diagnostics };
}
async function updateImage(table, row, image) {
  const u = new URL(BASE + "/rest/v1/" + table);
  u.searchParams.set("id", "eq." + row.id);
  u.searchParams.set("imagem_url", row.imagem_url ? "eq." + row.imagem_url : "is.null");
  const r = await get(u, {
    method: "PATCH",
    headers: authHeaders({ "Content-Type": "application/json", Prefer: "return=minimal" }),
    body: JSON.stringify({ imagem_url: image })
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
    lomadee: await loadLomadee(),
    products: await catalogProducts(),
    offers: [...offers, ...curated],
    manualLogos
  };
  console.log("[Enriquecimento] fila=" + queue.length + " ofertas=" + offers.length + " curadas=" + curated.length + " catálogo=" + context.products.length);
  let processed = 0, updated = 0, skipped = 0, failed = 0;
  for (const [table, rows] of [["ofertas_fila", queue], ["ofertas", offers]]) {
    for (const row of rows) {
      const old = String(row.imagem_url || "");
      const review = needsReview(row), forced = FORCE && forceTarget(row);
      const telegramCdn = isTelegramCdnUrl(old);
      const telegramCdnValid = telegramCdn ? await validateTelegramCdnImage(old) : true;
      const imageRow = telegramCdn && !telegramCdnValid ? { ...row, __telegramCdnInvalid: true } : row;
      const priorityReview = row.imagem_origem === "telegram_post" || telegramCdn;
      if (!review && !forced && !priorityReview && telegramCdnValid
        && healthyExistingImage(old, row.anunciante || row.loja || row.nome_anunciante, imageRow)) { skipped++; continue; }
      processed++;
      try {
        const result = await resolve(row, context);
        const replace = canReplaceImage(old, result.url, result.stage, row.anunciante || row.loja || row.nome_anunciante, imageRow);
        if (result.url !== old && replace && !DRY_RUN) { await updateImage(table, row, result.url); updated++; }
        else if (result.url !== old && !replace) result.diagnostics.push("não-regressão: imagem existente preservada por ter qualidade igual/superior");
        else if (result.url !== old && DRY_RUN) result.diagnostics.push("dry_run: alteração simulada, sem PATCH no Supabase");
        console.log(JSON.stringify({
          tabela: table, id: row.id, anunciante: row.anunciante || row.loja || "",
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
  console.log("[Enriquecimento] resumo=" + JSON.stringify({ processadas: processed, atualizadas: updated, ignoradas_validas: skipped, falhas: failed, dry_run: DRY_RUN }));
  if (failed) process.exitCode = 1;
}
export const __test = {
  genericImage, healthyExistingImage, imageQuality, canReplaceImage, genericOfferTitle,
  sameAdvertiser, scoreProduct, exactTelegramUrl, domainForAdvertiser,
  imageCompatibleForAdvertiser, isProductSpecificMagalu, isInfluencerMagaluLogo,
  localLogoSlug, localStoreLogo, isTelegramCdnUrl, shouldProbeExistingImage,
  validateTelegramCdnImage, probeTelegramCdnImage, normalizeAdvertiserKey, manualStoreLogo,
  telegramPhoto, fromTelegram, fromCatalog, resolve, genericOfferTitle
};
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error("[Enriquecimento] Falha fatal:", error?.stack || error); process.exitCode = 1; });
}
