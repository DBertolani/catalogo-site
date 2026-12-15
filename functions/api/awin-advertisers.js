import { authorizeRequest, json } from "../_utils/telegram.js";
import { syncAwinAdvertisers } from "../_utils/affiliate-links.js";

export async function onRequestGet(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    const advertisers = await syncAwinAdvertisers(auth, context.env || {});
    return json({
      ok: true,
      publisher_id: 750521,
      total: advertisers.length,
      sincronizado_em: new Date().toISOString(),
      advertisers
    });
  } catch (error) {
    const message = error?.message || "Falha ao sincronizar anunciantes aprovados na Awin.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401
      : /AWIN_TOKEN|obrigatório|configurado/i.test(message) ? 503 : 502;
    return json({ ok: false, error: message }, status);
  }
}
