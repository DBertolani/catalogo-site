import { inferirMarca } from "../../shared/brand-utils.mjs";

const ADMIN_EMAIL = "danilobertolani@gmail.com";
const FALLBACK_IMAGE = "https://ofertasincriveis.deab.com.br/logo.png";
const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function safeEqual(left, right) {
  const a = new TextEncoder().encode(String(left || ""));
  const b = new TextEncoder().encode(String(right || ""));
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function authorizeRequest(request, env, { allowCron = false } = {}) {
  const baseUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const anonKey = String(env.SUPABASE_ANON_KEY || "").trim();
  const serviceKey = String(env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!baseUrl || !anonKey) throw new Error("SUPABASE_URL e SUPABASE_ANON_KEY precisam estar configurados.");
  if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY é obrigatório para operações administrativas do Telegram.");

  const cronHeader = request.headers.get("x-cron-secret") || "";
  if (allowCron && env.CRON_SECRET && safeEqual(cronHeader, env.CRON_SECRET)) {
    if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY é obrigatório para execução agendada.");
    return {
      baseUrl, anonKey, serviceKey, apiKey: serviceKey,
      authorization: "Bearer " + serviceKey, mode: "cron"
    };
  }

  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  if (!token) throw new Error("Autenticação obrigatória.");
  const userResponse = await fetch(baseUrl + "/auth/v1/user", {
    headers: { apikey: anonKey, Authorization: "Bearer " + token },
    signal: AbortSignal.timeout(8000)
  });
  if (!userResponse.ok) throw new Error("Sessão Supabase inválida ou expirada.");
  const user = await userResponse.json();
  if (String(user?.email || "").trim().toLowerCase() !== ADMIN_EMAIL) {
    throw new Error("Acesso restrito ao administrador.");
  }
  return {
    baseUrl, anonKey, serviceKey, apiKey: serviceKey,
    authorization: "Bearer " + serviceKey, mode: "admin"
  };
}

export function restHeaders(auth, schema = "afiliados", extra = {}) {
  const serviceKey = String(auth?.serviceKey || "").trim();
  if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY é obrigatório para consultar ou gravar dados no schema " + schema + ".");
  return {
    apikey: serviceKey,
    Authorization: "Bearer " + serviceKey,
    Accept: "application/json",
    "Content-Type": "application/json",
    "Accept-Profile": schema,
    "Content-Profile": schema,
    ...extra
  };
}

export async function loadRecentTelegramIdentities(auth) {
  const endpoint = new URL(auth.baseUrl + "/rest/v1/ofertas_fila");
  endpoint.searchParams.set("select", "id,status,origem_chave,hash_dedup,expira_em,created_at,imagem_url,rede,codigo_externo");
  endpoint.searchParams.set("created_at", "gte." + new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString());
  endpoint.searchParams.set("order", "created_at.desc");
  endpoint.searchParams.set("limit", "5000");
  const response = await fetch(endpoint, {
    headers: restHeaders(auth, "afiliados", { Range: "0-4999" }),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("Falha ao carregar identidades recentes da fila Telegram (" + response.status + ").");
  const rows = await response.json();
  const publishedUrl = new URL(auth.baseUrl + "/rest/v1/ofertas");
  publishedUrl.searchParams.set("select", "id,origem_chave");
  publishedUrl.searchParams.set("ativo", "eq.true");
  publishedUrl.searchParams.set("origem_chave", "not.is.null");
  publishedUrl.searchParams.set("limit", "5000");
  const publishedResponse = await fetch(publishedUrl, {
    headers: restHeaders(auth, "afiliados", { Range: "0-4999" }),
    signal: AbortSignal.timeout(10000)
  });
  if (!publishedResponse.ok) throw new Error("Falha ao carregar identidades de ofertas já publicadas (" + publishedResponse.status + ").");
  const publishedRows = await publishedResponse.json();
  const byOrigin = new Map();
  const byHash = new Map();
  const byPublishedOrigin = new Set();
  for (const row of rows) {
    if (row.origem_chave && !byOrigin.has(row.origem_chave)) byOrigin.set(row.origem_chave, row);
    if (row.hash_dedup && !byHash.has(row.hash_dedup)) byHash.set(row.hash_dedup, row);
  }
  for (const row of publishedRows) if (row.origem_chave) byPublishedOrigin.add(row.origem_chave);
  return { byOrigin, byHash, byPublishedOrigin };
}

export async function clearPendingTelegramQueue(auth) {
  const response = await fetch(auth.baseUrl + "/rest/v1/rpc/limpar_fila_telegram_pendentes", {
    method: "POST",
    headers: restHeaders(auth, "afiliados"),
    body: "{}",
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw await postgrestFailure("Falha ao limpar pendências e reiniciar os cursores Telegram", response);
  return response.json();
}

export async function loadNetworkConfigs(auth) {
  const url = new URL(auth.baseUrl + "/rest/v1/config_redes");
  url.searchParams.set("select", "rede,nome_exibicao,affiliate_id,logo_url,sub_id_padrao,ativo");
  url.searchParams.set("ativo", "eq.true");
  const response = await fetch(url, {
    headers: restHeaders(auth, "afiliados"),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("Não foi possível consultar config_redes (" + response.status + ").");
  return response.json();
}

function safeHttpsUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (!host || host === "localhost" || host.endsWith(".local")
      || /^(?:127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)
      || host === "::1" || host.startsWith("fc") || host.startsWith("fd")) return null;
    return url;
  } catch { return null; }
}

export function isValidStoredImage(value) {
  const url = safeHttpsUrl(value);
  if (!url) return false;
  const host = url.hostname.toLowerCase();
  if (host === "telegram.org" || host.endsWith(".telegram.org") || host === "telesco.pe" || host.endsWith(".telesco.pe")) return false;
  if (/placeholder|no[-_]?image|image[-_]?not[-_]?available|unavailable/i.test(url.pathname + url.search)) return false;
  return true;
}

function isValidTelegramImage(value) {
  const url = safeHttpsUrl(value);
  return Boolean(url && /^cdn\d*\.telesco\.pe$/i.test(url.hostname)
    && !/placeholder|no[-_]?image|image[-_]?not[-_]?available|unavailable/i.test(url.pathname + url.search));
}

export async function uploadImageBytes(bytes, contentType, objectPath, auth) {
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength < 1 || bytes.byteLength > 5 * 1024 * 1024) {
    throw new Error("Imagem vazia ou maior que 5 MB.");
  }
  const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
  const mime = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (!allowed.includes(mime)) throw new Error("Formato de imagem não permitido.");
  const path = objectPath.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(auth.baseUrl + "/storage/v1/object/ofertas-imagens/" + path, {
    method: "POST",
    headers: {
      apikey: auth.apiKey,
      Authorization: auth.authorization,
      "Content-Type": mime,
      "Cache-Control": "public, max-age=31536000",
      "x-upsert": "false"
    },
    body: bytes,
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    if (response.status === 409 || /already exists|duplicate/i.test(detail)) {
      return auth.baseUrl + "/storage/v1/object/public/ofertas-imagens/" + path;
    }
    throw new Error("Falha ao salvar imagem no Storage (" + response.status + "): " + detail.slice(0, 180));
  }
  return auth.baseUrl + "/storage/v1/object/public/ofertas-imagens/" + path;
}

export async function uploadTelegramImage(remoteUrl, objectPath, auth) {
  const parsed = safeHttpsUrl(remoteUrl);
  if (!parsed || !(parsed.hostname.endsWith(".telesco.pe") || parsed.hostname === "telegram.org")) {
    throw new Error("URL de imagem do Telegram não permitida.");
  }
  const response = await fetch(parsed.toString(), {
    headers: { Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8" },
    redirect: "manual",
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok || response.status >= 300) throw new Error("Não foi possível baixar a imagem do canal.");
  if (Number(response.headers.get("content-length") || 0) > 5 * 1024 * 1024) throw new Error("Imagem do canal maior que 5 MB.");
  const mime = response.headers.get("content-type") || "";
  const extension = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : mime.includes("gif") ? "gif" : "jpg";
  const finalPath = objectPath.replace(/\.img$/i, "." + extension);
  const bytes = await response.arrayBuffer();
  return uploadImageBytes(bytes, mime, finalPath, auth);
}

function decodeHtml(value) {
  return String(value || "")
    .replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">").replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

export function extractTelegramWidgetImageFromHtml(html) {
  const anchors = [...String(html || "").matchAll(/<a\b[^>]*>/gi)].map(match => match[0]);
  for (const anchor of anchors) {
    const classValue = (anchor.match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i) || []).slice(1).find(Boolean) || "";
    if (!/(?:^|\s)tgme_widget_message_photo_wrap(?:\s|$)/i.test(classValue)) continue;
    const styleRaw = (anchor.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i) || []).slice(1).find(Boolean) || "";
    const style = decodeHtml(styleRaw);
    const match = style.match(/background-image\s*:\s*url\(\s*(?:(["'])(.*?)\1|([^)]*?))\s*\)/i);
    const raw = (match?.[2] || match?.[3] || "").trim().replace(/\\\//g, "/");
    if (isValidTelegramImage(raw)) return safeHttpsUrl(raw).toString();
  }
  return "";
}

export function extractSocialMetaImageFromHtml(html, pageUrl) {
  const source = String(html || "");
  const tags = [...source.matchAll(/<meta\b[^>]*>/gi)].map(match => match[0]);
  const rejected = url => /\.ico(?:$|[?#])|google\.com\/s2\/favicons|favicon|logo|brandmark|banner|icon|sprite|payment|selo|(?:^|[\/_-])(?:16|24|32|48|64|96|128)x(?:16|24|32|48|64|96|128)(?:[\/_?.-]|$)|(?:^|[?&])(?:sz|size|width|height|w|h)=(?:[1-9]?[0-9]|1[0-7][0-9])(?:&|$)/i.test(url);
  for (const preferred of ["og:image", "twitter:image", "twitter:image:src"]) {
    for (const tag of tags) {
      const name = (tag.match(/\b(?:property|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i) || []).slice(1).find(Boolean) || "";
      if (name.toLowerCase() !== preferred) continue;
      const content = (tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i) || []).slice(1).find(Boolean) || "";
      if (!content) continue;
      try {
        const image = safeHttpsUrl(new URL(decodeHtml(content), pageUrl).toString());
        if (image && !rejected(image.toString()) && isValidStoredImage(image.toString())) return image.toString();
      } catch { /* tenta a próxima tag social */ }
    }
  }
  // Alguns e-commerces não publicam og:image, mas informam Product.image no JSON-LD.
  for (const match of source.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const root = JSON.parse(match[1].trim());
      const pending = [root];
      while (pending.length) {
        const node = pending.pop();
        if (Array.isArray(node)) { pending.push(...node); continue; }
        if (!node || typeof node !== "object") continue;
        const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
        if (types.some(type => String(type).toLowerCase() === "product")) {
          const values = Array.isArray(node.image) ? node.image : [node.image];
          for (const value of values) {
            const candidate = typeof value === "string" ? value : value?.url || value?.contentUrl || "";
            try {
              const image = safeHttpsUrl(new URL(decodeHtml(candidate), pageUrl).toString());
              if (image && !rejected(image.toString()) && isValidStoredImage(image.toString())) return image.toString();
            } catch { /* tenta outra imagem do produto */ }
          }
        }
        for (const value of Object.values(node)) if (value && typeof value === "object") pending.push(value);
      }
    } catch { /* JSON-LD inválido; mantém a busca nos demais blocos */ }
  }
  return "";
}

const MAGALU_INTERMEDIATE_HOST = /(?:^|\.)magazinevoce\.com\.br$|(?:^|\.)magazineluiza\.com\.br$|(?:^|\.)divulgador\.magalu\.com$|(?:^|\.)maga\.lu$|(?:^|\.)magalu\.vc$|^oi\.deab\.com\.br$/i;
const MAGALU_FINAL_HOST = /(?:^|\.)magazinevoce\.com\.br$|(?:^|\.)magazineluiza\.com\.br$/i;

function decodeImageHtml(value) {
  return decodeHtml(String(value || "").replace(/\\\//g, "/").replace(/&quot;/gi, '"'));
}

export function extractMagaluImageFromHtml(html, pageUrl) {
  const tags = [...String(html || "").matchAll(/<meta\b[^>]*>/gi)].map((match) => match[0]);
  for (const tag of tags) {
    const property = (tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
    if (property.toLowerCase() !== "og:image") continue;
    const content = (tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
    if (!content) continue;
    try {
      const image = new URL(decodeImageHtml(content), pageUrl);
      if (isValidStoredImage(image.toString())) return image.toString();
    } catch { /* tenta o CDN oficial abaixo */ }
  }
  const normalized = decodeImageHtml(html);
  const mlcdn = normalized.match(/https:\/\/a-static\.mlcdn\.com\.br\/[^"'<>\\\s)]+/i)?.[0] || "";
  return isValidStoredImage(mlcdn) ? mlcdn : "";
}

export async function resolveMagaluProductImage(targetUrl, diagnostics = null) {
  const note = (message) => { if (Array.isArray(diagnostics)) diagnostics.push(message); };
  let current = safeHttpsUrl(targetUrl);
  if (!current || !MAGALU_INTERMEDIATE_HOST.test(current.hostname)) {
    note("URL de origem fora dos domínios permitidos da Magazine Luiza.");
    return "";
  }
  for (let hop = 0; hop < 6; hop++) {
    let response;
    try {
      response = await fetch(current.toString(), {
        headers: {
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
          "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
          Referer: "https://www.magazineluiza.com.br/",
          "Cache-Control": "no-cache, no-store, max-age=0",
          Pragma: "no-cache",
          "Upgrade-Insecure-Requests": "1"
        },
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(12000)
      });
    } catch (error) {
      note("Falha de conexão com " + current.hostname + ": " + (error?.message || "erro de rede"));
      break;
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) {
        note("Redirecionamento Magalu sem cabeçalho Location.");
        return "";
      }
      let next;
      try { next = safeHttpsUrl(new URL(location, current)); } catch { next = null; }
      if (!next || !MAGALU_INTERMEDIATE_HOST.test(next.hostname)) {
        note("Redirecionamento para domínio não autorizado.");
        return "";
      }
      current = next;
      continue;
    }
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (!response.ok || !contentType.includes("text/html")) {
      note("HTTP " + response.status + " em " + current.hostname + " (" + (contentType || "sem content-type") + ").");
      break;
    }
    const finalUrl = safeHttpsUrl(response.url || current.toString());
    if (!finalUrl || !MAGALU_FINAL_HOST.test(finalUrl.hostname)) {
      note("A página final não permaneceu em magazinevoce.com.br ou magazineluiza.com.br.");
      break;
    }
    const html = (await response.text()).slice(0, 2 * 1024 * 1024);
    const image = extractMagaluImageFromHtml(html, finalUrl.toString());
    if (image) return image;
    note("Página final sem og:image ou URL a-static.mlcdn.com.br.");
    break;
  }
  // Busca pelo código do produto quando a URL afiliada expirou ou não tem og:image.
  const original = safeHttpsUrl(targetUrl);
  const pathParts = original?.pathname.split("/").filter(Boolean) || [];
  const productMarker = pathParts.indexOf("p");
  const productCode = productMarker >= 0
    ? (pathParts[productMarker + 2] || pathParts[productMarker + 1])
    : pathParts.at(-1);
  if (productCode && /^[a-z0-9_-]{5,40}$/i.test(productCode)) {
    const fallbackUrl = "https://www.magazineluiza.com.br/busca/" + encodeURIComponent(productCode) + "/";
    try {
      const fallback = await fetch(fallbackUrl, {
        headers: { Accept: "text/html,application/xhtml+xml", "Accept-Language": "pt-BR,pt;q=0.9", "User-Agent": "Mozilla/5.0 (compatible; DEABOffersBot/1.0)" },
        redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(8000)
      });
      const finalUrl = safeHttpsUrl(fallback.url || fallbackUrl);
      const contentType = (fallback.headers.get("content-type") || "").toLowerCase();
      if (fallback.ok && contentType.includes("text/html") && finalUrl && MAGALU_FINAL_HOST.test(finalUrl.hostname)) {
        const html = (await fallback.text()).slice(0, 2 * 1024 * 1024);
        const image = extractMagaluImageFromHtml(html, finalUrl.toString());
        if (image) return image;
      }
      note("Busca Magalu pelo código " + productCode + " não retornou imagem definitiva.");
    } catch (error) {
      note("Fallback de imagem pelo código Magalu falhou: " + (error?.message || "erro de rede"));
    }
  }
  note("Página Magalu sem imagem definitiva após tentativa por URL e código/slug.");
  return "";
}

export async function resolveOfferImage({ targetUrl, network, networks, auth, diagnostics = null }) {
  if (String(network || "").toLowerCase() === "magalu") {
    return resolveMagaluProductImage(targetUrl, diagnostics);
  }
  const config = (networks || []).find((item) => item.rede === network);
  const configuredLogo = safeHttpsUrl(config?.logo_url)?.toString() || "";
  const logo = configuredLogo && !/\.ico(?:$|[?#])|google\.com\/s2\/favicons|favicon|(?:^|[\/_-])(?:16|24|32|48|64|96|128)x(?:16|24|32|48|64|96|128)(?:[\/_?.-]|$)|(?:^|[?&])(?:sz|size|width|height|w|h)=(?:[1-9]?[0-9]|1[0-7][0-9])(?:&|$)/i.test(configuredLogo) ? configuredLogo : "";
  let target = safeHttpsUrl(targetUrl);
  // Links Awin guardam o destino original no parâmetro ued; tente a página do produto diretamente.
  if (target && /(?:^|\.)awin1\.com$/i.test(target.hostname)) {
    const destination = target.searchParams.get("ued");
    if (destination) {
      const direct = safeHttpsUrl(destination);
      if (direct) target = direct;
    }
  }
  if (target) {
    for (let hop = 0; hop < 5 && target; hop++) {
      try {
        const response = await fetch(target.toString(), {
          headers: { Accept: "text/html,application/xhtml+xml" },
          redirect: "manual",
          signal: AbortSignal.timeout(4000)
        });
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const location = response.headers.get("location");
          if (!location) break;
          target = safeHttpsUrl(new URL(location, target).toString());
          continue;
        }
        if (response?.ok && (response.headers.get("content-type") || "").includes("text/html")) {
          const html = (await response.text()).slice(0, 1024 * 1024);
          const image = extractSocialMetaImageFromHtml(html, response.url || target.toString());
          if (image) return image;
        }
        break;
      } catch { break; /* usa a logo cadastrada ou o favicon da loja */ }
    }
  }
  const host = target?.hostname?.toLowerCase().replace(/^www\./, "") || "";
  const trackingHost = /(?:awin1?\.com|tidd\.ly|lmdee\.link|bit\.ly|amzn\.to|t\.me|telegram\.me|oi\.deab\.com\.br)/i.test(host);
  const brandLogo = host && !trackingHost ? "https://logo.clearbit.com/" + encodeURIComponent(host) + "?size=512" : "";
  return logo || brandLogo || FALLBACK_IMAGE;
}

async function postgrestFailure(prefix, response) {
  const detail = (await response.text().catch(() => "")).replace(/\\s+/g, " ").trim().slice(0, 240);
  return new Error(prefix + " (HTTP " + response.status + ")" + (detail ? ": " + detail : "."));
}

async function sha256(value) {
  const bytes = new TextEncoder().encode(String(value || ""));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function lookupRowsByOrigin(auth, table, originKey, select = "id,origem_chave") {
  if (!originKey) return [];
  const endpoint = new URL(auth.baseUrl + "/rest/v1/" + table);
  endpoint.searchParams.set("select", select);
  endpoint.searchParams.set("origem_chave", "eq." + originKey);
  endpoint.searchParams.set("limit", "1");
  const response = await fetch(endpoint, {
    headers: restHeaders(auth, "afiliados"),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw await postgrestFailure("Falha ao consultar " + table + " por origem_chave", response);
  return response.json();
}

async function lookupQueueByIdentity(auth, row) {
  const endpoint = new URL(auth.baseUrl + "/rest/v1/ofertas_fila");
  endpoint.searchParams.set("select", "id,status,origem_chave,hash_dedup,expira_em");
  const clauses = [];
  if (row.origem_chave) clauses.push("origem_chave.eq." + row.origem_chave);
  if (row.hash_dedup) clauses.push("hash_dedup.eq." + row.hash_dedup);
  if (!clauses.length) return [];
  endpoint.searchParams.set("or", "(" + clauses.join(",") + ")");
  endpoint.searchParams.set("limit", "2");
  const response = await fetch(endpoint, {
    headers: restHeaders(auth, "afiliados"),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw await postgrestFailure("Falha ao verificar fila por origem_chave/hash_dedup", response);
  return response.json();
}

function chooseQueueMatch(rows, row) {
  return rows.find((item) => item.hash_dedup && item.hash_dedup === row.hash_dedup)
    || rows.find((item) => item.origem_chave && item.origem_chave === row.origem_chave)
    || rows[0]
    || null;
}

async function renewQueueRow(auth, existing, row) {
  const endpoint = new URL(auth.baseUrl + "/rest/v1/ofertas_fila");
  endpoint.searchParams.set("id", "eq." + existing.id);
  const payload = {
    ...row,
    origem_chave: existing.origem_chave || row.origem_chave,
    status: existing.status || "pendente",
    expira_em: row.expira_em
  };
  if (!isValidStoredImage(payload.imagem_url)) {
    if (isValidStoredImage(existing.imagem_url)) payload.imagem_url = existing.imagem_url;
    else delete payload.imagem_url;
  }
  let response = await fetch(endpoint, {
    method: "PATCH",
    headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000)
  });
  if (response.ok) return;
  const detail = await response.text().catch(() => "");
  if (response.status !== 409 && !/"code"\s*:\s*"23505"|duplicate key value violates unique constraint/i.test(detail)) {
    throw new Error("Falha ao renovar rascunho existente por duplicidade (" + response.status + "): " + detail.slice(0, 240));
  }
  // Outro registro venceu a corrida pelo hash: renova a expiração dele sem tentar
  // substituir seu conteúdo nem propagar o conflito de unicidade.
  const matches = await lookupQueueByIdentity(auth, row);
  const match = chooseQueueMatch(matches, row);
  if (!match) return;
  const expirationUrl = new URL(auth.baseUrl + "/rest/v1/ofertas_fila");
  expirationUrl.searchParams.set("id", "eq." + match.id);
  response = await fetch(expirationUrl, {
    method: "PATCH",
    headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
    body: JSON.stringify({ expira_em: row.expira_em }),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw await postgrestFailure("Falha ao renovar expiração do rascunho duplicado", response);
}


function descricaoTelegramConsumidor(row, tipo) {
  const rede = String(row.rede || "outros").toLowerCase();
  const anunciante = rede === "magalu" || /parceiro\s+magalu|magazine\s+luiza/i.test(String(row.anunciante || ""))
    ? "Magazine Luiza"
    : rede === "mercadolivre" || /mercado\s+livre/i.test(String(row.anunciante || ""))
      ? "Mercado Livre" : String(row.anunciante || "loja parceira").trim();
  const cupons = [...new Set([row.cupom, ...(Array.isArray(row.cupons_adicionais) ? row.cupons_adicionais : [])]
    .map((value) => String(value || "").trim().toUpperCase()).filter(Boolean))];
  const isVitrine = rede === "magalu" && (tipo === "vitrine_magalu" || row.badge === "Vitrine Magalu" || (row.codigos_produto || []).length > 1);
  if (isVitrine) {
    return "Seleção especial de ofertas na loja oficial Magazine Luiza. "
      + (cupons.length ? "Cupons disponíveis: " + cupons.join(", ") + ". " : "")
      + "Confira os produtos participantes diretamente na vitrine.";
  }
  const raw = String(row.texto_bruto || "");
  const installment = raw.match(/(?:\bou\s*)?(\d{1,2}x\s+de\s+R\$\s*[\d.]+(?:,\d{1,2})?(?:\s+sem\s+juros)?)/i)?.[1]?.replace(/\s+/g, " ").trim()
    || (/\bno\s+pix\b/i.test(raw) ? "Preço promocional no Pix." : "");
  const parts = [];
  if (installment) parts.push(installment);
  if (cupons.length) parts.push("Cupom: " + cupons.join(", ") + ".");
  parts.push("Oferta verificada na loja oficial " + (anunciante || "loja parceira")
    + ". Confira disponibilidade, prazo de entrega e condições atualizadas diretamente no site parceiro.");
  return parts.join(" ");
}

export async function syncPublishedOffer(auth, row, networkConfig = {}) {
  const payload = {
    rede: row.rede,
    anunciante: String(row.rede || "").toLowerCase() === "magalu" || /magazinevoce\.com\.br|magazineluiza\.com\.br|divulgador\.magalu\.com|maga\.lu|magalu\.vc|magazineadbertolani|\bmagalu\b|\bmagazine\s+luiza\b/i.test([row.anunciante, row.titulo, row.url_afiliado].join(" ")) ? "Magazine Luiza" : (row.anunciante || "Parceiro"),
    produto_id_externo: row.codigo_externo || (Array.isArray(row.codigos_produto) ? row.codigos_produto.join("+") : "") || row.origem_chave,
    titulo: row.titulo,
    marca: String(row.marca || "").trim() || inferirMarca(row.titulo, row.anunciante) || null,
    categoria: row.categoria || null,
    preco_original: row.preco_original || null,
    preco_atual: Number(row.preco_atual) || 0,
    comissao_estimada: row.comissao_estimada == null ? null : String(row.comissao_estimada),
    link_afiliado: row.url_afiliado || row.url_original,
    sub_id: networkConfig?.sub_id_padrao || "site_ofertas",
    ativo: true,
    atualizado_em: new Date().toISOString(),
    expira_em: row.expira_em,
    origem_chave: row.origem_chave,
    badge: row.badge || null,
    codigos_produto: Array.isArray(row.codigos_produto) ? row.codigos_produto : null
  };
  if (isValidStoredImage(row.imagem_url) || (String(row.rede || "").toLowerCase() !== "magalu" && row.imagem_origem === "telegram_post" && isValidTelegramImage(row.imagem_url))) payload.imagem_url = row.imagem_url;
  const endpoint = new URL(auth.baseUrl + "/rest/v1/ofertas");
  if (payload.origem_chave) endpoint.searchParams.set("on_conflict", "origem_chave");
  const response = await fetch(endpoint, {
    method: "POST",
    headers: restHeaders(auth, "afiliados", { Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    const duplicate = response.status === 409 || /"code"\s*:\s*"23505"|duplicate key value violates unique constraint/i.test(detail);
    if (!duplicate) throw new Error("Falha ao atualizar a vitrine pública da oferta (" + response.status + "): " + detail.slice(0, 180));
    let existing = row.origem_chave
      ? await lookupRowsByOrigin(auth, "ofertas", row.origem_chave, "id,origem_chave")
      : [];
    if (!existing.length && payload.produto_id_externo) {
      const identityUrl = new URL(auth.baseUrl + "/rest/v1/ofertas");
      identityUrl.searchParams.set("select", "id,origem_chave");
      identityUrl.searchParams.set("rede", "eq." + payload.rede);
      identityUrl.searchParams.set("produto_id_externo", "eq." + payload.produto_id_externo);
      identityUrl.searchParams.set("limit", "1");
      const identityResponse = await fetch(identityUrl, {
        headers: restHeaders(auth, "afiliados"),
        signal: AbortSignal.timeout(8000)
      });
      if (!identityResponse.ok) throw await postgrestFailure("Falha ao consultar oferta pública por produto", identityResponse);
      existing = await identityResponse.json();
    }
    if (existing.length) {
      const updateUrl = new URL(auth.baseUrl + "/rest/v1/ofertas");
      updateUrl.searchParams.set("id", "eq." + existing[0].id);
      const updated = await fetch(updateUrl, {
        method: "PATCH",
        headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000)
      });
      if (!updated.ok) throw await postgrestFailure("Falha ao atualizar oferta pública duplicada", updated);
    } else {
      throw new Error("A oferta pública conflitou com uma chave única, mas não foi localizada para atualização.");
    }
  }
}

export async function saveOfferDrafts(drafts, { auth, networks = [], importedImageUrl = "", sourceLabel = "", recentIdentities = null, imageCache = null } = {}) {
  const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
  const safeDrafts = (drafts || []).filter((draft) => {
    if (String(draft.rede || "").toLowerCase() !== "lomadee") return true;
    const link = String(draft.url_afiliado || "");
    const validLink = /^https:\/\/(?:[a-z0-9-]+\.)?lmdee\.link\//i.test(link);
    const store = String(draft.anunciante || "").trim();
    return validLink && store && !/^(?:anunciante lomadee|loja parceira|lomadee)$/i.test(store)
      && !/^https?:\/\//i.test(String(draft.titulo || ""));
  });
  const payloads = await Promise.all(safeDrafts.map(async (draft) => {
    const { tipo, tag_ml_badge, link_warning, metadados_ml, ...row } = draft;
    row.marca = String(row.marca || "").trim() || inferirMarca(row.titulo, row.anunciante) || null;
    const importBadge = link_warning || tag_ml_badge || row.badge || null;
    const network = String(row.rede || "outros").toLowerCase();
    const networkConfig = networks.find((item) => item.rede === network);
    const targetUrl = row.url_afiliado || row.url_original || "";
    const isVitrine = network === "magalu" && tipo === "vitrine_magalu";
    const suppliedImage = isValidStoredImage(row.imagem_url) && row.imagem_origem !== "telegram_post"
      && !(network === "magalu" && tipo === "produto" && /logo_influ_magalu/i.test(row.imagem_url || ""))
      ? safeHttpsUrl(row.imagem_url)?.toString() || "" : "";
    const importedImage = isValidStoredImage(importedImageUrl)
      && !(network === "magalu" && tipo === "produto" && /logo_influ_magalu/i.test(importedImageUrl))
      ? safeHttpsUrl(importedImageUrl)?.toString() || "" : "";
    const telegramPostImage = network === "magalu" && row.imagem_origem === "telegram_post"
      ? (() => {
        const url = safeHttpsUrl(row.imagem_url);
        const host = url?.hostname.toLowerCase() || "";
        return url && (host === "telesco.pe" || host.endsWith(".telesco.pe") || /^cdn\d+\.telegram\.org$/.test(host))
          ? url.toString() : "";
      })() : "";
    let imageUrl = network === "magalu"
      ? (suppliedImage || importedImage)
      : (safeHttpsUrl(row.imagem_url)?.toString() || importedImage);
    let imageOrigin = isVitrine
      ? (imageUrl ? (row.imagem_origem === "telegram_post" ? "telegram_post" : "link_colado") : "capa_vitrine")
      : imageUrl ? (importedImageUrl && imageUrl === safeHttpsUrl(importedImageUrl)?.toString() ? "upload_admin" : "link_colado")
        : "nenhuma";
    if (!imageUrl) {
      const resolvedImage = imageCache?.get(targetUrl) || await resolveOfferImage({ targetUrl, network, networks, auth });
      if (imageCache && targetUrl) imageCache.set(targetUrl, resolvedImage);
      const logoUrl = safeHttpsUrl(networkConfig?.logo_url)?.toString() || "";
      if (isVitrine) {
        imageUrl = resolvedImage && resolvedImage !== logoUrl && resolvedImage !== FALLBACK_IMAGE
          ? resolvedImage : "/assets/img/capa-magalu-vitrine.svg";
        imageOrigin = imageUrl === "/assets/img/capa-magalu-vitrine.svg" ? "capa_vitrine" : "pagina_oferta";
      } else if (network === "magalu" && tipo === "produto" && telegramPostImage
        && (!resolvedImage || /logo_influ_magalu/i.test(resolvedImage) || (logoUrl && resolvedImage === logoUrl))) {
        imageUrl = telegramPostImage;
        imageOrigin = "telegram_post";
      } else {
        imageUrl = resolvedImage;
        imageOrigin = logoUrl && imageUrl === logoUrl ? "logo_anunciante"
          : imageUrl === FALLBACK_IMAGE ? "logo_deab" : "pagina_oferta";
      }
    }
    const hashSource = row.hash_dedup || [network, row.codigo_externo, row.titulo, row.cupom, targetUrl].join("|");
    const identity = network === "magalu" && isVitrine
      ? "magalu:vitrine:" + String(row.cupom || await sha256((row.codigos_produto || []).join("+"))).toLowerCase()
      : network === "magalu" && row.codigo_externo
        ? "magalu:prod:" + String(row.codigo_externo).toLowerCase()
        : network + ":hash:" + await sha256(hashSource);
    return {
      ...row,
      anunciante: network === "magalu" || /magazinevoce\.com\.br|magazineluiza\.com\.br|divulgador\.magalu\.com|maga\.lu|magalu\.vc|magazineadbertolani|\bmagalu\b|\bmagazine\s+luiza\b/i.test([row.anunciante, row.titulo, targetUrl].join(" "))
        ? "Magazine Luiza" : row.anunciante,
      descricao: descricaoTelegramConsumidor({ ...row, rede: network }, tipo),
      origem: "telegram_parser",
      rede: network,
      origem_chave: row.origem_chave || identity,
      expira_em: expiresAt,
      badge: isVitrine ? "Vitrine Magalu" : importBadge,
      codigos_produto: Array.isArray(row.codigos_produto) ? row.codigos_produto : null,
      imagem_url: imageUrl || null,
      imagem_origem: imageOrigin,
      enquadramento_imagem: row.enquadramento_imagem || "contain",
      status: "pendente",
      texto_bruto: sourceLabel ? (String(row.texto_bruto || "") + "\n[Fonte: " + sourceLabel + "]").slice(0, 12000) : row.texto_bruto || null,
      hash_dedup: await sha256(hashSource)
    };
  }));

  for (const row of payloads) {
    if (recentIdentities?.byPublishedOrigin?.has(row.origem_chave)) continue;
    // A consulta em lote no início do canal substitui os SELECTs repetidos.
    const queueMatch = recentIdentities?.byHash?.get(row.hash_dedup)
      || recentIdentities?.byOrigin?.get(row.origem_chave)
      || null;
    if (queueMatch) {
      if (queueMatch.origem_chave) row.origem_chave = queueMatch.origem_chave;
      if (queueMatch.id) await renewQueueRow(auth, queueMatch, row);
      continue;
    }
    const inserted = await fetch(auth.baseUrl + "/rest/v1/ofertas_fila", {
      method: "POST", headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
      body: JSON.stringify(row), signal: AbortSignal.timeout(10000)
    });
    if (!inserted.ok) {
      const detail = await inserted.text().catch(() => "");
      const duplicate = inserted.status === 409 || /"code"\s*:\s*"23505"|duplicate key value violates unique constraint/i.test(detail);
      if (!duplicate) throw new Error("Falha ao inserir rascunho (" + inserted.status + "): " + detail.slice(0, 240));
      const queueRows = await lookupQueueByIdentity(auth, row);
      const recovered = chooseQueueMatch(queueRows, row);
      if (recovered) {
        await renewQueueRow(auth, recovered, row);
        if (recentIdentities) {
          if (recovered.hash_dedup) recentIdentities.byHash.set(recovered.hash_dedup, recovered);
          if (recovered.origem_chave) recentIdentities.byOrigin.set(recovered.origem_chave, recovered);
        }
      }
      continue;
    }
    const cached = { id: null, status: "pendente", origem_chave: row.origem_chave, hash_dedup: row.hash_dedup };
    if (recentIdentities) {
      recentIdentities.byHash.set(row.hash_dedup, cached);
      recentIdentities.byOrigin.set(row.origem_chave, cached);
    }
  }
    return payloads.map((row) => ({ titulo: row.titulo, rede: row.rede, hash_dedup: row.hash_dedup, origem_chave: row.origem_chave }));
}

export async function fetchChannelPosts(username, beforeId = null) {
  const pageUrl = new URL("https://t.me/s/" + encodeURIComponent(username));
  if (Number.isSafeInteger(Number(beforeId)) && Number(beforeId) > 0) pageUrl.searchParams.set("before", String(beforeId));
  pageUrl.searchParams.set("_deab_nocache", String(Date.now()));
  const response = await fetch(pageUrl, {
    headers: {
      Accept: "text/html",
      "User-Agent": "Mozilla/5.0 (compatible; DEABOffersBot/1.0)",
      "Cache-Control": "no-cache, no-store, max-age=0",
      Pragma: "no-cache"
    },
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("Telegram respondeu HTTP " + response.status + " para @" + username + ".");
  const html = await response.text();
  const chunks = html.split(/(?=<div\b[^>]*class=["'][^"']*tgme_widget_message_wrap)/i);
  const posts = [];
  for (const chunk of chunks) {
    if (!/tgme_widget_message_wrap/.test(chunk)) continue;
    const postRef = (chunk.match(/\bdata-post=["']([^"']+)["']/i) || [])[1] || "";
    const id = Number(postRef.split("/").pop());
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const datetime = (chunk.match(/<time\b[^>]*\bdatetime=["\']([^"\']+)["\']/i) || [])[1] || "";
    const textHtml = (chunk.match(/<div\b[^>]*class=["'][^"']*tgme_widget_message_text[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) || [])[1] || "";
    const text = decodeHtml(textHtml
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li)>/gi, "\n")
      .replace(/<[^>]+>/g, " "))
      .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    const messageLinks = [...textHtml.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)]
      .map((match) => decodeHtml(match[1]).trim())
      .filter((href) => /^https?:\/\//i.test(href) && !/^(?:https?:\/\/)?t\.me\//i.test(href));
    const linkedUrls = [...new Set(messageLinks)].filter((href) => !text.includes(href));
    const postText = [text, ...linkedUrls].filter(Boolean).join("\n");
    const imageUrl = extractTelegramWidgetImageFromHtml(chunk);
    posts.push({ id, text: postText, datetime: decodeHtml(datetime), imageUrl });
  }
  const unique = new Map(posts.map((post) => [post.id, post]));
  return [...unique.values()].sort((a, b) => a.id - b.id);
}

export async function updateChannelCursor(auth, channelId, postId) {
  const endpoint = new URL(auth.baseUrl + "/rest/v1/canais_telegram");
  endpoint.searchParams.set("id", "eq." + channelId);
  const response = await fetch(endpoint, {
    method: "PATCH",
    headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
    body: JSON.stringify({ ultimo_post_id: postId, atualizado_em: new Date().toISOString() }),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("Falha ao atualizar o cursor do canal (" + response.status + ").");
}
