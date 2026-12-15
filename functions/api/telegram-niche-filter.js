import { authorizeRequest, json, restHeaders } from "../_utils/telegram.js";
const DEFAULT_ALLOWED = ["smartphone","celular","xiaomi","poco","redmi","samsung","galaxy","motorola","iphone","notebook","tablet","tv","smart tv","monitor","fone","smartwatch","air fryer","geladeira","ar condicionado","lavadora","eletrodomestico"];
async function loadConfig(auth) {
  const url = new URL(auth.baseUrl + "/rest/v1/config_filtro_telegram");
  url.searchParams.set("select", "ativo,palavras_permitidas,palavras_bloqueadas,updated_at");
  url.searchParams.set("id", "eq.1");
  const response = await fetch(url, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("Falha ao consultar filtro de nicho (" + response.status + ").");
  const rows = await response.json();
  return rows[0] || { ativo: true, palavras_permitidas: DEFAULT_ALLOWED, palavras_bloqueadas: [], updated_at: null };
}
export async function onRequestGet(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    return json({ ok: true, ...await loadConfig(auth) });
  } catch (error) {
    const message = error?.message || "Falha ao carregar filtro de nicho.";
    return json({ ok: false, error: message }, /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500);
  }
}
export async function onRequestPost(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    const body = await context.request.json();
    const parse = value => [...new Set((Array.isArray(value) ? value : []).map(item => String(item || "").trim().slice(0, 60)).filter(Boolean))].slice(0, 100);
    const payload = {
      id: 1, ativo: body?.ativo === true,
      palavras_permitidas: parse(body?.palavras_permitidas),
      palavras_bloqueadas: parse(body?.palavras_bloqueadas),
      updated_at: new Date().toISOString()
    };
    const url = new URL(auth.baseUrl + "/rest/v1/config_filtro_telegram");
    url.searchParams.set("on_conflict", "id");
    const response = await fetch(url, {
      method: "POST",
      headers: restHeaders(auth, "afiliados", { Prefer: "resolution=merge-duplicates,return=representation" }),
      body: JSON.stringify(payload), signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error("Falha ao salvar filtro de nicho (" + response.status + ").");
    const rows = await response.json();
    return json({ ok: true, ...(rows[0] || payload) });
  } catch (error) {
    const message = error?.message || "Falha ao salvar filtro de nicho.";
    return json({ ok: false, error: message }, /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500);
  }
}
