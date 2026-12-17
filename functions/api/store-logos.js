import {
  authorizeRequest, json, restHeaders
} from "../_utils/telegram.js";

const BUCKET = "ofertas-imagens";
const MAX_BYTES = 500 * 1024;
const ALLOWED = new Map([
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["webp", "image/webp"]
]);

export function normalizeAdvertiserKey(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 180);
}
export function validateLogoUrl(value) {
  const raw = String(value || "").trim();
  if (!raw || /^data:/i.test(raw)) return { ok: false, error: "Use uma URL HTTPS direta; base64/data: não é aceito." };
  let url;
  try { url = new URL(raw); } catch { return { ok: false, error: "URL inválida. Cole o link direto do arquivo de imagem." }; }
  if (url.protocol !== "https:" || url.username || url.password) return { ok: false, error: "A imagem precisa usar HTTPS, sem usuário ou senha na URL." };
  const host = url.hostname.toLowerCase();
  if ((host === "google.com" || host.endsWith(".google.com")) && /\/imgres/i.test(url.pathname)) {
    return { ok: false, error: "Links de busca do Google Imagens não são aceitos. Use o link direto do arquivo." };
  }
  if (/\.(?:svg|ico|avif|gif)(?:$|[?#])/i.test(url.href)) {
    return { ok: false, error: "Formato não aceito. Use PNG, JPG/JPEG ou WebP." };
  }
  return { ok: true, url: url.toString() };
}
export function validateLogoFileMetadata(file) {
  const name = String(file?.name || "").toLowerCase();
  const extension = name.includes(".") ? name.split(".").pop() : "";
  const expectedMime = ALLOWED.get(extension);
  if (!expectedMime || !ALLOWED.has(extension)) return { ok: false, error: "Formato não aceito. Envie PNG, JPG/JPEG ou WebP; SVG, ICO, AVIF e GIF são bloqueados." };
  if (String(file?.type || "").toLowerCase() !== expectedMime) return { ok: false, error: "A extensão e o MIME do arquivo não correspondem. Envie PNG, JPG/JPEG ou WebP válido." };
  if (!Number.isFinite(Number(file?.size)) || Number(file.size) <= 0 || Number(file.size) > MAX_BYTES) {
    return { ok: false, error: "O arquivo deve ter tamanho entre 1 byte e 500 KB." };
  }
  return { ok: true, extension: extension === "jpeg" ? "jpg" : extension, mime: expectedMime };
}
export function validateLogoBuffer(buffer, mime) {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer || []);
  if (mime === "image/png") return b.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i) => b[i] === v);
  if (mime === "image/jpeg") return b.length >= 3 && b[0] === 255 && b[1] === 216 && b[2] === 255;
  if (mime === "image/webp") return b.length >= 12
    && String.fromCharCode(...b.slice(0,4)) === "RIFF"
    && String.fromCharCode(...b.slice(8,12)) === "WEBP";
  return false;
}
function missingTable(response, detail) {
  return response.status === 404 || /42P01|PGRST205|lojas_logos.*does not exist|relation .* does not exist/i.test(detail || "");
}
function headers(auth, extra = {}) {
  return {
    apikey: auth.serviceKey,
    Authorization: "Bearer " + auth.serviceKey,
    Accept: "application/json",
    "Accept-Profile": "afiliados",
    "Content-Profile": "afiliados",
    ...extra
  };
}
async function readRows(auth, table, select) {
  const url = new URL(auth.baseUrl + "/rest/v1/" + table);
  url.searchParams.set("select", select);
  url.searchParams.set("limit", "5000");
  const response = await fetch(url, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Falha ao consultar " + table + " (" + response.status + ").");
  const rows = await response.json();
  return Array.isArray(rows) ? rows : [];
}
function needsManualLogo(row, kind) {
  const image = String(row?.imagem_url || "").trim();
  const origin = String(row?.imagem_origem || row?.imagem_tipo || "").toLowerCase();
  if (origin === "telegram_post" || origin === "promocao" || origin === "manual_upload" || origin === "manual_url") return false;
  if (origin === "logo_anunciante") return false;
  const deabFallback = image === "/logo.png" || /ofertasincriveis[.]deab[.]com[.]br[/]logo[.]png(?:$|[?#])/i.test(image);
  const invalidPlaceholder = /placeholder|no[-_]?image|image[-_]?not[-_]?available|unavailable|favicon|google[.]com\/s2\/favicons/i.test(image);
  return !image || deabFallback || invalidPlaceholder;
}
function collectStoreCounts(rows, kind, stores) {
  for (const row of rows) {
    const name = String(row?.anunciante || "").trim();
    if (!name) continue;
    const key = normalizeAdvertiserKey(name);
    const item = stores.get(key) || { anunciante_chave: key, anunciante_nome: name, needs_logo_count: 0 };
    if (needsManualLogo(row, kind)) item.needs_logo_count++;
    stores.set(key, item);
  }
}
async function remoteLogoIsRaster(url) {
  let response;
  try {
    response = await fetch(url, { method: "HEAD", redirect: "follow", headers: { Accept: "image/png,image/jpeg,image/webp" }, signal: AbortSignal.timeout(5000) });
    if (response.status === 405 || response.status === 501) {
      response = await fetch(url, { method: "GET", redirect: "follow", headers: { Accept: "image/png,image/jpeg,image/webp", Range: "bytes=0-0" }, signal: AbortSignal.timeout(5000) });
    }
    const type = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const final = new URL(response.url || url);
    try { response.body?.cancel(); } catch {}
    return [200,206].includes(response.status) && final.protocol === "https:"
      && ["image/png","image/jpeg","image/webp"].includes(type);
  } catch { return false; }
}
async function tableExists(auth) {
  const url = new URL(auth.baseUrl + "/rest/v1/lojas_logos");
  url.searchParams.set("select", "anunciante_chave");
  url.searchParams.set("limit", "1");
  const response = await fetch(url, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(5000) });
  if (response.ok) return true;
  const detail = await response.text().catch(() => "");
  if (missingTable(response, detail)) return false;
  throw new Error("Falha ao verificar afiliados.lojas_logos (" + response.status + ").");
}
function replaceableImage(row, kind) {
  const image = String(row?.imagem_url || "").trim();
  const origin = String(row?.imagem_origem || row?.imagem_tipo || "").toLowerCase();
  if (origin === "telegram_post" || origin === "pagina_oferta" || origin === "promocao"
    || origin === "manual_upload" || origin === "manual_url" || origin === "logo_anunciante") return false;
  if (/logo_influ_magalu/i.test(image)) return false;
  const deabFallback = image === "/logo.png" || /ofertasincriveis[.]deab[.]com[.]br[/]logo[.]png(?:$|[?#])/i.test(image);
  const invalidPlaceholder = /placeholder|no[-_]?image|image[-_]?not[-_]?available|unavailable|favicon|google[.]com\/s2\/favicons/i.test(image);
  return !image || deabFallback || invalidPlaceholder;
}
async function patchRow(auth, table, id, payload) {
  const url = new URL(auth.baseUrl + "/rest/v1/" + table);
  url.searchParams.set("id", "eq." + id);
  const response = await fetch(url, {
    method: "PATCH",
    headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("Falha ao aplicar logo em " + table + " (" + response.status + ").");
}
async function applyLogoToExisting(auth, advertiserKey, logoUrl) {
  const result = { fila: 0, ofertas: 0, curadas: 0, falhas: [] };
  const definitions = [
    ["ofertas_fila", "id,anunciante,imagem_url,imagem_origem", "fila"],
    ["ofertas", "id,anunciante,imagem_url", "ofertas"],
    ["ofertas_curadas", "id,anunciante,imagem_url,imagem_tipo", "curadas"]
  ];
  for (const [table, select, kind] of definitions) {
    try {
      const rows = await readRows(auth, table, select);
      for (const row of rows) {
        if (normalizeAdvertiserKey(row.anunciante) !== advertiserKey || !replaceableImage(row, kind)) continue;
        const payload = { imagem_url: logoUrl };
        if (kind === "fila") payload.imagem_origem = "logo_anunciante";
        if (kind === "curadas") payload.imagem_tipo = "logo_anunciante";
        await patchRow(auth, table, row.id, payload);
        result[kind]++;
      }
    } catch (error) {
      result.falhas.push(table + ": " + (error?.message || "falha ao aplicar"));
    }
  }
  return result;
}
async function uploadFile(auth, file, advertiserKey) {
  const metadata = validateLogoFileMetadata(file);
  if (!metadata.ok) throw new Error(metadata.error);
  const buffer = new Uint8Array(await file.arrayBuffer());
  if (!validateLogoBuffer(buffer, metadata.mime)) throw new Error("O conteúdo do arquivo não corresponde a PNG, JPG/JPEG ou WebP válido.");
  const objectPath = "logos/" + advertiserKey + "/" + Date.now() + "-" + crypto.randomUUID() + "." + metadata.extension;
  const response = await fetch(auth.baseUrl + "/storage/v1/object/" + BUCKET + "/" + objectPath, {
    method: "POST",
    headers: {
      apikey: auth.serviceKey,
      Authorization: "Bearer " + auth.serviceKey,
      "Content-Type": metadata.mime,
      "Cache-Control": "public, max-age=31536000",
      "x-upsert": "false"
    },
    body: buffer,
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("Falha no upload do logo ao Supabase Storage (" + response.status + ").");
  return auth.baseUrl + "/storage/v1/object/public/" + BUCKET + "/" + objectPath;
}
export async function onRequestGet(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    const stores = new Map();
    const [fila, ofertas, curadas] = await Promise.all([
      readRows(auth, "ofertas_fila", "id,anunciante,imagem_url,imagem_origem").catch(() => []),
      readRows(auth, "ofertas", "id,anunciante,imagem_url").catch(() => []),
      readRows(auth, "ofertas_curadas", "id,anunciante,imagem_url,imagem_tipo").catch(() => [])
    ]);
    collectStoreCounts(fila, "fila", stores);
    collectStoreCounts(ofertas, "ofertas", stores);
    collectStoreCounts(curadas, "curated", stores);
    const tableAvailable = await tableExists(auth);
    let logos = [];
    if (tableAvailable) logos = await readRows(auth, "lojas_logos", "anunciante_chave,anunciante_nome,nome_amigavel,logo_url,atualizado_em").catch(() => []);
    const logoMap = new Map(logos.map(row => [row.anunciante_chave, row]));
    const list = [...stores.values()].map(store => ({
      ...store,
      ...(logoMap.get(store.anunciante_chave) || {}),
      has_logo: !!logoMap.get(store.anunciante_chave)?.logo_url
    })).sort((a,b) => b.needs_logo_count - a.needs_logo_count || a.anunciante_nome.localeCompare(b.anunciante_nome,"pt-BR"));
    return json({ ok: true, table_available: tableAvailable, stores: list });
  } catch (error) {
    const message = error?.message || "Falha ao carregar logos das lojas.";
    return json({ ok: false, error: message }, /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500);
  }
}
export async function onRequestPost(context) {
  let uploadedObjectPath = "";
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    if (!await tableExists(auth)) return json({
      ok: false,
      table_missing: true,
      error: "A tabela afiliados.lojas_logos ainda não existe. Crie-a com o SQL fornecido e tente novamente."
    }, 409);
    const contentType = context.request.headers.get("Content-Type") || "";
    let advertiser = "", friendlyName = "", logoUrl = "", apply = true, file = null;
    if (/multipart\/form-data/i.test(contentType)) {
      const form = await context.request.formData();
      advertiser = String(form.get("anunciante") || "").trim();
      friendlyName = String(form.get("nome_amigavel") || "").trim();
      apply = String(form.get("aplicar") ?? "true") !== "false";
      file = form.get("arquivo");
    } else {
      const body = await context.request.json();
      advertiser = String(body?.anunciante || "").trim();
      friendlyName = String(body?.nome_amigavel || "").trim();
      logoUrl = String(body?.logo_url || "").trim();
      apply = body?.aplicar !== false;
    }
    if (!advertiser) return json({ ok: false, error: "Informe o nome do anunciante/loja." }, 400);
    if (advertiser.length > 180 || friendlyName.length > 100) return json({ ok: false, error: "Nome da loja ou nome amigável muito longo." }, 400);
    const key = normalizeAdvertiserKey(advertiser);
    if (!key) return json({ ok: false, error: "Não foi possível normalizar o nome da loja." }, 400);
    if (file && typeof file.arrayBuffer === "function") {
      const metadata = validateLogoFileMetadata(file);
      if (!metadata.ok) return json({ ok: false, error: metadata.error }, 400);
      logoUrl = await uploadFile(auth, file, key);
      uploadedObjectPath = new URL(logoUrl).pathname.split("/storage/v1/object/public/" + BUCKET + "/")[1] || "";
    } else {
      const validation = validateLogoUrl(logoUrl);
      if (!validation.ok) return json({ ok: false, error: validation.error }, 400);
      logoUrl = validation.url;
      if (!await remoteLogoIsRaster(logoUrl)) return json({
        ok: false,
        error: "O link não respondeu como imagem PNG, JPG/JPEG ou WebP direta. Verifique se não é uma página HTML ou se o servidor permite acesso à imagem."
      }, 400);
    }
    const row = {
      anunciante_chave: key,
      anunciante_nome: advertiser,
      nome_amigavel: friendlyName || null,
      logo_url: logoUrl,
      atualizado_em: new Date().toISOString()
    };
    const upsertUrl = new URL(auth.baseUrl + "/rest/v1/lojas_logos");
    upsertUrl.searchParams.set("on_conflict", "anunciante_chave");
    const saved = await fetch(upsertUrl, {
      method: "POST",
      headers: restHeaders(auth, "afiliados", { Prefer: "resolution=merge-duplicates,return=representation" }),
      body: JSON.stringify(row),
      signal: AbortSignal.timeout(10000)
    });
    if (!saved.ok) {
      const detail = await saved.text().catch(() => "");
      if (uploadedObjectPath) {
        await fetch(auth.baseUrl + "/storage/v1/object/" + BUCKET + "/" + uploadedObjectPath, {
          method: "DELETE", headers: { apikey: auth.serviceKey, Authorization: "Bearer " + auth.serviceKey }
        }).catch(() => {});
      }
      if (missingTable(saved, detail)) return json({ ok: false, table_missing: true, error: "Tabela afiliados.lojas_logos não encontrada. Crie-a com o SQL fornecido." }, 409);
      throw new Error("Falha ao salvar logo da loja (" + saved.status + "): " + detail.slice(0,160));
    }
    const applied = apply ? await applyLogoToExisting(auth, key, logoUrl) : { fila:0, ofertas:0, curadas:0, falhas:[] };
    return json({ ok: true, logo_url: logoUrl, aplicada: applied });
  } catch (error) {
    const message = error?.message || "Falha ao salvar logo da loja.";
    return json({ ok: false, error: message }, /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500);
  }
}
export const __test = {
  normalizeAdvertiserKey, validateLogoUrl, validateLogoFileMetadata, validateLogoBuffer,
  needsManualLogo, replaceableImage, MAX_BYTES
};
