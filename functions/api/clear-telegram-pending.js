import { authorizeRequest, clearPendingTelegramQueue, json } from "../_utils/telegram.js";

export async function onRequestPost(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    const result = await clearPendingTelegramQueue(auth);
    return json({ ok: true, result });
  } catch (error) {
    const message = error?.message || "Falha ao limpar a fila do Telegram.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401
      : /obrigatório|configurad/i.test(message) ? 503 : 500;
    return json({ ok: false, error: message }, status);
  }
}
