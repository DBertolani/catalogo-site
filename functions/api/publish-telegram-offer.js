import { authorizeRequest, json, loadNetworkConfigs, syncPublishedOffer } from "../_utils/telegram.js";

export async function onRequestPost(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    if (!auth.serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY é obrigatória para publicar no catálogo público.");
    const body = await context.request.json();
    const row = body?.oferta || {};
    if (!row.origem_chave || !row.titulo || !row.url_afiliado) {
      return json({ ok: false, error: "Oferta Telegram incompleta para publicação pública." }, 400);
    }
    const networks = await loadNetworkConfigs(auth);
    const networkConfig = networks.find((item) => item.rede === row.rede) || {};
    await syncPublishedOffer(auth, row, networkConfig);
    return json({ ok: true, origem_chave: row.origem_chave });
  } catch (error) {
    const message = error?.message || "Falha ao publicar oferta no catálogo público.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401 : /obrigatória|configurad/i.test(message) ? 503 : 500;
    return json({ ok: false, error: message }, status);
  }
}
