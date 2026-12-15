import { authorizeRequest, json, restHeaders } from "../_utils/telegram.js";

export async function onRequestGet(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {}, { allowCron: true });
    const endpoint = new URL(auth.baseUrl + "/rest/v1/canais_telegram");
    endpoint.searchParams.set("select", "id,nome,username,rede_padrao,ativo");
    endpoint.searchParams.set("ativo", "eq.true");
    endpoint.searchParams.set("order", "username.asc");
    endpoint.searchParams.set("limit", "100");
    const response = await fetch(endpoint, {
      headers: restHeaders(auth, "afiliados"),
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error("Falha ao consultar canais Telegram ativos (" + response.status + ").");
    const channels = await response.json();
    return json({ ok: true, versao: 1, channels: Array.isArray(channels) ? channels : [] });
  } catch (error) {
    const message = error?.message || "Falha ao consultar canais Telegram.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500;
    return json({ ok: false, error: message }, status);
  }
}
