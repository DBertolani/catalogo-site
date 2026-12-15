import { authorizeRequest, json, restHeaders } from "../_utils/telegram.js";
import { syncAwinAdvertisers, loadJoinedAwinAdvertisers } from "../_utils/affiliate-links.js";

export async function onRequestGet(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    await syncAwinAdvertisers(auth, context.env || {});
    const saved = await loadJoinedAwinAdvertisers(auth);
    const advertisers = saved.map(row => ({
      advertiser_id: String(row.advertiser_id),
      name: row.nome,
      displayUrl: row.display_url,
      validDomains: (row.dominios_validos || []).map(domain => ({ domain })),
      modo_nicho: row.modo_nicho || "filtrar_nicho"
    }));
    return json({
      ok: true, publisher_id: 750521, total: advertisers.length,
      sincronizado_em: new Date().toISOString(), advertisers
    });
  } catch (error) {
    const message = error?.message || "Falha ao sincronizar anunciantes aprovados na Awin.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401
      : /AWIN_TOKEN|obrigatório|configurado/i.test(message) ? 503 : 502;
    return json({ ok: false, error: message }, status);
  }
}

export async function onRequestPost(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    const body = await context.request.json();
    const advertiserId = String(body?.advertiser_id || "").trim();
    const modo = String(body?.modo_nicho || "").trim();
    if (!/^\\d+$/.test(advertiserId) || !["importar_tudo", "filtrar_nicho"].includes(modo)) {
      return json({ ok: false, error: "advertiser_id e modo_nicho inválidos." }, 400);
    }
    const endpoint = new URL(auth.baseUrl + "/rest/v1/anunciantes_awin");
    endpoint.searchParams.set("advertiser_id", "eq." + advertiserId);
    endpoint.searchParams.set("ativo", "eq.true");
    const response = await fetch(endpoint, {
      method: "PATCH",
      headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
      body: JSON.stringify({ modo_nicho: modo }),
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error("Falha ao salvar modo de nicho Awin (" + response.status + ").");
    return json({ ok: true, advertiser_id: advertiserId, modo_nicho: modo });
  } catch (error) {
    const message = error?.message || "Falha ao salvar modo de nicho Awin.";
    return json({ ok: false, error: message }, /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500);
  }
}
