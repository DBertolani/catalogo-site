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
    baseUrl, anonKey, serviceKey, apiKey: serviceKey || anonKey,
    authorization: "Bearer " + (serviceKey || token), mode: "admin"
  };
}

export function restHeaders(auth, schema = "afiliados", extra = {}) {
  return {
    apikey: auth.apiKey,
    Authorization: auth.authorization,
    Accept: "application/json",
    "Content-Type": "application/json",
    "Accept-Profile": schema,
    "Content-Profile": schema,
    ...extra
  };
}

export async function loadNetworkConfigs(auth) {
  const url = new URL(auth.baseUrl + "/rest/v1/config_redes");
  url.searchParams.set("select", "rede,nome_exibicao,affiliate_id,logo_url,ativo");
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

export async function resolveOfferImage({ targetUrl, network, networks, auth }) {
  const config = (networks || []).find((item) => item.rede === network);
  const logo = safeHttpsUrl(config?.logo_url)?.toString() || "";
  const target = safeHttpsUrl(targetUrl);
  if (target) {
    try {
      const timeout = AbortSignal.timeout(4000);
      let pageUrl = target;
      let response = null;
      for (let redirectCount = 0; redirectCount <= 3; redirectCount++) {
        response = await fetch(pageUrl.toString(), {
          headers: { Accept: "text/html,application/xhtml+xml" },
          redirect: "manual",
          signal: timeout
        });
        if (response.status < 300 || response.status >= 400) break;
        const location = response.headers.get("location");
        if (!location || redirectCount === 3) { response = null; break; }
        const nextUrl = safeHttpsUrl(new URL(location, pageUrl).toString());
        if (!nextUrl) { response = null; break; }
        pageUrl = nextUrl;
      }
      if (response?.ok && (response.headers.get("content-type") || "").includes("text/html")) {
        const html = (await response.text()).slice(0, 1024 * 1024);
        const tags = [...html.matchAll(/<meta\b[^>]*>/gi)].map((match) => match[0]);
        for (const tag of tags) {
          const property = (tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
          if (property.toLowerCase() !== "og:image") continue;
          const content = (tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
          if (!content) continue;
          try {
            const image = new URL(decodeHtml(content), pageUrl);
            if (image.protocol === "https:" && !image.username && !image.password) return image.toString();
          } catch { /* tenta próximo meta */ }
        }
      }
    } catch { /* o fallback é intencional quando o site não responde em 4 s */ }
  }
  return logo || FALLBACK_IMAGE;
}

async function sha256(value) {
  const bytes = new TextEncoder().encode(String(value || ""));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function saveOfferDrafts(drafts, { auth, networks = [], importedImageUrl = "", sourceLabel = "" } = {}) {
  const payloads = await Promise.all((drafts || []).map(async (draft) => {
    const { tipo, ...row } = draft;
    const network = String(row.rede || "outros").toLowerCase();
    const networkConfig = networks.find((item) => item.rede === network);
    const targetUrl = row.url_afiliado || row.url_original || "";
    let imageUrl = safeHttpsUrl(row.imagem_url)?.toString() || safeHttpsUrl(importedImageUrl)?.toString() || "";
    let imageOrigin = imageUrl ? (importedImageUrl && imageUrl === safeHttpsUrl(importedImageUrl)?.toString() ? "upload_admin" : "link_colado") : "nenhuma";
    if (!imageUrl) {
      imageUrl = await resolveOfferImage({ targetUrl, network, networks, auth });
      const logoUrl = safeHttpsUrl(networkConfig?.logo_url)?.toString() || "";
      imageOrigin = logoUrl && imageUrl === logoUrl ? "logo_anunciante"
        : imageUrl === FALLBACK_IMAGE ? "logo_deab" : "pagina_oferta";
    }
    const hashSource = row.hash_dedup || [network, row.codigo_externo, row.titulo, row.cupom, targetUrl].join("|");
    const payload = {
      ...row,
      origem: "telegram_parser",
      rede: network,
      imagem_url: imageUrl,
      imagem_origem: imageOrigin,
      enquadramento_imagem: row.enquadramento_imagem || "contain",
      status: "pendente",
      texto_bruto: sourceLabel ? (String(row.texto_bruto || "") + "\n[Fonte: " + sourceLabel + "]").slice(0, 12000) : row.texto_bruto || null,
      hash_dedup: await sha256(hashSource)
    };
    delete payload.tipo;
    return payload;
  }));

  if (payloads.length) {
    const endpoint = new URL(auth.baseUrl + "/rest/v1/ofertas_fila");
    endpoint.searchParams.set("on_conflict", "hash_dedup");
    const response = await fetch(endpoint, {
      method: "POST",
      headers: restHeaders(auth, "afiliados", { Prefer: "resolution=ignore-duplicates,return=minimal" }),
      body: JSON.stringify(payloads),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error("Falha ao inserir rascunhos (" + response.status + "): " + detail.slice(0, 240));
    }
  }
  return payloads.map((row) => ({ titulo: row.titulo, rede: row.rede, hash_dedup: row.hash_dedup }));
}

export async function fetchChannelPosts(username, beforeId = null) {
  const pageUrl = new URL("https://t.me/s/" + encodeURIComponent(username));
  if (Number.isSafeInteger(Number(beforeId)) && Number(beforeId) > 0) pageUrl.searchParams.set("before", String(beforeId));
  const response = await fetch(pageUrl, {
    headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0 (compatible; DEABOffersBot/1.0)" },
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
    const textHtml = (chunk.match(/<div\b[^>]*class=["'][^"']*tgme_widget_message_text[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) || [])[1] || "";
    const text = decodeHtml(textHtml
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li)>/gi, "\n")
      .replace(/<[^>]+>/g, " "))
      .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    const photoSection = (chunk.match(/<a\b[^>]*class=["'][^"']*tgme_widget_message_photo_wrap[^"']*["'][^>]*>/i) || [])[0] || "";
    const photoStyle = (photoSection.match(/\bstyle=["']([^"']+)["']/i) || [])[1] || "";
    const imageUrl = (photoStyle.match(/background-image\s*:\s*url\((?:["']?)([^)"']+)(?:["']?)\)/i) || [])[1] || "";
    posts.push({ id, text, imageUrl: decodeHtml(imageUrl) });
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
