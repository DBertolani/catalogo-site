import { parseTelegramMessages } from "../../admin/telegram-parser.mjs";
import { convertDraftAffiliateLinks } from "../_utils/affiliate-links.js";
import {
  json, loadNetworkConfigs, uploadImageBytes, saveOfferDrafts
} from "../_utils/telegram.js";

function sameSecret(left, right) {
  const a = new TextEncoder().encode(String(left || ""));
  const b = new TextEncoder().encode(String(right || ""));
  if (!a.length || a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a[i] ^ b[i];
  return result === 0;
}

async function importTelegramPhoto(photo, env, auth, messageId) {
  const token = String(env.TELEGRAM_BOT_TOKEN || "").trim();
  if (!token || !photo?.file_id) return "";
  const infoResponse = await fetch("https://api.telegram.org/bot" + token + "/getFile?file_id=" + encodeURIComponent(photo.file_id), {
    signal: AbortSignal.timeout(8000)
  });
  if (!infoResponse.ok) throw new Error("Telegram getFile falhou.");
  const info = await infoResponse.json();
  const filePath = info?.result?.file_path;
  if (!info.ok || !filePath || filePath.includes("..")) throw new Error("Telegram não retornou um caminho de imagem válido.");
  const fileResponse = await fetch("https://api.telegram.org/file/bot" + token + "/" + filePath, {
    redirect: "manual",
    signal: AbortSignal.timeout(12000)
  });
  if (!fileResponse.ok || fileResponse.status >= 300) throw new Error("Não foi possível baixar a foto encaminhada.");
  if (Number(fileResponse.headers.get("content-length") || 0) > 5 * 1024 * 1024) throw new Error("Foto encaminhada maior que 5 MB.");
  const bytes = await fileResponse.arrayBuffer();
  let mime = fileResponse.headers.get("content-type") || "image/jpeg";
  if (!mime.startsWith("image/")) {
    mime = /\.png$/i.test(filePath) ? "image/png" : /\.webp$/i.test(filePath) ? "image/webp" : /\.gif$/i.test(filePath) ? "image/gif" : "image/jpeg";
  }
  const extension = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : mime.includes("gif") ? "gif" : "jpg";
  return uploadImageBytes(bytes, mime, "telegram/webhook/" + messageId + "-" + Date.now() + "." + extension, auth);
}

export async function onRequestPost(context) {
  const env = context.env || {};
  const expectedSecret = String(env.TELEGRAM_WEBHOOK_SECRET || "").trim();
  const receivedSecret = context.request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
  if (!expectedSecret || !sameSecret(receivedSecret, expectedSecret)) {
    return json({ ok: false, error: "Webhook não autorizado." }, 401);
  }

  try {
    const contentLength = Number(context.request.headers.get("Content-Length") || 0);
    if (contentLength > 65536) return json({ ok: false, error: "Atualização muito grande." }, 413);
    const update = await context.request.json();
    const message = update?.message || update?.edited_message;
    if (!message) return json({ ok: true, ignored: true, reason: "update_sem_mensagem" });
    const adminChatId = String(env.TELEGRAM_ADMIN_CHAT_ID || "").trim();
    if (!adminChatId) return json({ ok: false, error: "TELEGRAM_ADMIN_CHAT_ID não configurado." }, 503);
    if (String(message.chat?.id || "") !== adminChatId || message.chat?.type !== "private") {
      return json({ ok: true, ignored: true, reason: "chat_nao_autorizado" });
    }

    const text = String(message.text || message.caption || "").trim();
    if (!text) return json({ ok: true, ignored: true, reason: "mensagem_sem_texto" });

    const serviceKey = String(env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
    const baseUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
    if (!serviceKey || !baseUrl) throw new Error("SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórios para o webhook.");
    const auth = {
      baseUrl,
      anonKey: String(env.SUPABASE_ANON_KEY || "").trim(),
      serviceKey,
      apiKey: serviceKey,
      authorization: "Bearer " + serviceKey,
      mode: "webhook"
    };

    let imageUrl = "";
    const photos = Array.isArray(message.photo) ? message.photo : [];
    if (photos.length) {
      const largest = photos.reduce((best, item) => Number(item.file_size || 0) >= Number(best.file_size || 0) ? item : best, photos[0]);
      try {
        imageUrl = await importTelegramPhoto(largest, env, auth, message.message_id);
      } catch (error) {
        console.warn("Foto encaminhada não arquivada:", error?.message || error);
      }
    }

    const networks = await loadNetworkConfigs(auth);
    const magaluAffiliateId = networks.find((item) => item.rede === "magalu")?.affiliate_id || "";
    const drafts = parseTelegramMessages(text, { magaluAffiliateId });
    if (!drafts.length) return json({ ok: true, rascunhos: 0, aviso: "Nenhuma oferta reconhecida pelo parser." });
    const convertedDrafts = await convertDraftAffiliateLinks(drafts, context.env || {}, context.request, auth);
    const saved = await saveOfferDrafts(convertedDrafts, {
      auth, networks, importedImageUrl: imageUrl,
      sourceLabel: "Telegram privado, mensagem " + message.message_id
    });
    return json({ ok: true, rascunhos: saved.length, imagem_arquivada: Boolean(imageUrl) });
  } catch (error) {
    return json({ ok: false, error: error?.message || "Falha ao importar mensagem do Telegram." }, 500);
  }
}
