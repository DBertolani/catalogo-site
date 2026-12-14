const ADMIN_EMAIL = "danilobertolani@gmail.com";
const BUCKET = "ofertas-imagens";
const MAX_POSTS = 10;
const MAX_IMAGE_BYTES = 7 * 1024 * 1024;
const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function safeTelegramUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (url.protocol !== "https:" || url.hostname !== "t.me" || url.username || url.password) return null;
    if (!/^\/[A-Za-z0-9_]{3,64}\/\d+\/?$/.test(url.pathname)) return null;
    url.search = "";
    url.hash = "";
    return url;
  } catch { return null; }
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function htmlText(html) {
  return decodeEntities(String(html || "")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/(?:p|div|blockquote|li)>/gi, "\n")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, ""))
    .replace(/[\t ]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function allowedImageUrl(value) {
  try {
    const url = new URL(decodeEntities(value));
    const host = url.hostname.toLowerCase();
    const allowed = host === "telegram.org" || host.endsWith(".telegram.org")
      || host === "telesco.pe" || host.endsWith(".telesco.pe")
      || host === "telegram-cdn.org" || host.endsWith(".telegram-cdn.org");
    return url.protocol === "https:" && allowed ? url : null;
  } catch { return null; }
}

function extractImage(html) {
  const photo = html.match(/<[^>]*class=["'][^"']*tgme_widget_message_photo_wrap[^"']*["'][^>]*>/i)?.[0] || "";
  const style = photo.match(/style=["']([^"']+)["']/i)?.[1] || "";
  const background = style.match(/background-image\s*:\s*url\((?:["']?)(https:\/\/[^)"']+)(?:["']?)\)/i)?.[1];
  const imgTag = html.match(/<img[^>]+class=["'][^"']*tgme_widget_message_photo[^"']*["'][^>]*>/i)?.[0] || "";
  const imgSrc = imgTag.match(/src=["']([^"']+)["']/i)?.[1];
  return allowedImageUrl(background || imgSrc || "");
}

async function extractPost(url) {
  const response = await fetch(url.toString() + "?embed=1", {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; DEABOffersBot/1.0)", Accept: "text/html" },
    redirect: "manual",
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error("Telegram respondeu HTTP " + response.status + " para " + url.pathname);
  const finalUrl = new URL(response.url);
  if (finalUrl.hostname !== "t.me") throw new Error("Redirecionamento inesperado ao consultar Telegram.");
  const html = await response.text();
  const textMatch = html.match(/<div[^>]*class=["'][^"']*tgme_widget_message_text[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  const text = htmlText(textMatch?.[1] || "");
  if (!text) throw new Error("Não foi possível extrair o texto da postagem pública.");
  return { text, imageUrl: extractImage(html) };
}

async function uploadTelegramImage(imageUrl, env, bearerToken, anonKey, serviceKey) {
  if (!imageUrl) return "";
  const response = await fetch(imageUrl.toString(), {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; DEABOffersBot/1.0)" },
    redirect: "manual",
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("Falha ao baixar imagem do Telegram: HTTP " + response.status);
  const finalUrl = allowedImageUrl(response.url);
  if (!finalUrl) throw new Error("O endereço final da imagem não pertence à infraestrutura do Telegram.");
  const type = (response.headers.get("content-type") || "").split(";")[0].toLowerCase();
  const extensions = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
  if (!extensions[type]) throw new Error("O Telegram retornou um formato de imagem não permitido.");
  const bytes = await response.arrayBuffer();
  if (!bytes.byteLength || bytes.byteLength > MAX_IMAGE_BYTES) throw new Error("A imagem excede o limite de 7 MB.");
  const storageKey = serviceKey || anonKey;
  const storageBearer = serviceKey || bearerToken;
  if (!env.SUPABASE_URL || !storageKey) throw new Error("Storage Supabase não configurado.");
  const path = "telegram/" + Date.now() + "-" + crypto.randomUUID() + "." + extensions[type];
  const endpoint = String(env.SUPABASE_URL).replace(/\/+$/, "") + "/storage/v1/object/" + BUCKET + "/" + path;
  const uploaded = await fetch(endpoint, {
    method: "POST",
    headers: {
      apikey: storageKey,
      Authorization: "Bearer " + storageBearer,
      "Content-Type": type,
      "Cache-Control": "public, max-age=31536000, immutable",
      "x-upsert": "false"
    },
    body: bytes
  });
  if (!uploaded.ok) throw new Error("Não foi possível salvar a imagem no Storage (HTTP " + uploaded.status + ").");
  return String(env.SUPABASE_URL).replace(/\/+$/, "") + "/storage/v1/object/public/" + BUCKET + "/" + path;
}

export async function onRequestPost(context) {
  const request = context.request;
  const env = context.env || {};
  const authorization = request.headers.get("Authorization") || "";
  const bearerToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  const anonKey = String(env.SUPABASE_ANON_KEY || "").trim();
  const serviceKey = String(env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!bearerToken || !env.SUPABASE_URL || (!anonKey && !serviceKey)) return json({ ok: false, error: "Autenticação Supabase não configurada." }, 401);

  try {
    const userResponse = await fetch(String(env.SUPABASE_URL).replace(/\/+$/, "") + "/auth/v1/user", {
      headers: { apikey: anonKey || serviceKey, Authorization: "Bearer " + bearerToken }
    });
    if (!userResponse.ok) return json({ ok: false, error: "Sessão inválida ou expirada." }, 401);
    const user = await userResponse.json();
    if (String(user?.email || "").trim().toLowerCase() !== ADMIN_EMAIL) return json({ ok: false, error: "Acesso restrito ao administrador." }, 403);

    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > 32768) return json({ ok: false, error: "A solicitação ultrapassa o limite permitido." }, 413);
    const body = await request.json();
    const rawUrls = Array.isArray(body?.urls) ? body.urls : [body?.urls || body?.url];
    const urls = [...new Set(rawUrls.map(safeTelegramUrl).filter(Boolean).map(url => url.toString()))];
    if (!urls.length || urls.length > MAX_POSTS) return json({ ok: false, error: "Informe de 1 a " + MAX_POSTS + " links públicos válidos do Telegram." }, 400);

    const posts = [];
    for (const value of urls) {
      const url = safeTelegramUrl(value);
      try {
        const post = await extractPost(url);
        let imageUrl = "";
        let imageError = "";
        if (post.imageUrl) {
          try { imageUrl = await uploadTelegramImage(post.imageUrl, env, bearerToken, anonKey, serviceKey); }
          catch (error) { imageError = error?.message || "Falha ao arquivar imagem."; }
        }
        posts.push({ url: value, text: post.text, image_url: imageUrl, image_error: imageError });
      } catch (error) {
        posts.push({ url: value, error: error?.message || "Falha ao importar postagem." });
      }
    }
    return json({ ok: true, posts });
  } catch (error) {
    return json({ ok: false, error: error?.message || "Falha ao importar postagens do Telegram." }, 400);
  }
}
