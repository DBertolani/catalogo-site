import { parseTelegramMessages } from "../../admin/telegram-parser.mjs";
import { convertDraftAffiliateLinks } from "../_utils/affiliate-links.js";
import {
  authorizeRequest, json, loadNetworkConfigs, saveOfferDrafts
} from "../_utils/telegram.js";

export async function onRequestPost(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    const contentLength = Number(context.request.headers.get("Content-Length") || 0);
    if (contentLength > 65536) return json({ ok: false, error: "Mensagem muito grande." }, 413);
    const body = await context.request.json();
    const raw = String(body?.mensagem || body?.text || "").trim();
    if (!raw) return json({ ok: false, error: "Informe o conteúdo da mensagem do Telegram." }, 400);

    const networks = await loadNetworkConfigs(auth);
    const affiliateId = networks.find((item) => item.rede === "magalu")?.affiliate_id || "";
    const drafts = parseTelegramMessages(raw, {
      affiliate_id: affiliateId,
      magaluAffiliateId: affiliateId
    });
    if (!drafts.length) return json({ ok: true, rascunhos: 0, aviso: "Nenhuma oferta reconhecida pelo parser." });

    const convertedDrafts = await convertDraftAffiliateLinks(drafts, context.env || {}, context.request, auth);
    const saved = await saveOfferDrafts(convertedDrafts, {
      auth, networks, sourceLabel: "Importação manual do painel"
    });
    return json({ ok: true, rascunhos: saved.length, ofertas: saved });
  } catch (error) {
    const message = error?.message || "Falha ao importar mensagens do Telegram.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401 : /obrigatório|configurad/i.test(message) ? 503 : 500;
    return json({ ok: false, error: message }, status);
  }
}
