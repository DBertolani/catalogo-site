import { authorizeRequest, json, restHeaders } from "../_utils/telegram.js";
const API = "https://api.lomadee.com.br";
async function fetchBrands(apiKey) {
  const brands = [];
  for (let page = 1; page <= 60; page++) {
    const url = new URL(API + "/affiliate/brands");
    url.searchParams.set("page", String(page));
    url.searchParams.set("limit", "50");
    const response = await fetch(url, { headers: { "x-api-key": apiKey, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error("Lomadee brands HTTP " + response.status + ".");
    const payload = await response.json();
    const batch = Array.isArray(payload.data) ? payload.data : [];
    brands.push(...batch);
    if (!batch.length || page >= Number(payload.pagination?.totalPages || 1)) break;
  }
  return brands;
}
async function loadSaved(auth) {
  const url = new URL(auth.baseUrl + "/rest/v1/anunciantes_lomadee");
  url.searchParams.set("select", "organization_id,nome,dominio,ativo,modo_nicho");
  url.searchParams.set("order", "nome.asc");
  const response = await fetch(url, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("Falha ao consultar anunciantes_lomadee (" + response.status + ").");
  return response.json();
}
async function syncSaved(auth, apiKey, saved) {
  const existing = new Map(saved.map(row => [String(row.organization_id), row]));
  const rows = (await fetchBrands(apiKey)).filter(item => item?.id).map(item => {
    const domain = String(item.site || item.url || "").trim().replace(/^https?:\/\//i, "").split("/")[0].toLowerCase().replace(/^www\./, "");
    const previous = existing.get(String(item.id));
    return {
      organization_id: String(item.id),
      nome: String(previous?.nome || item.name || item.title || domain || "Loja Lomadee").slice(0, 160),
      dominio: String(domain || previous?.dominio || "").slice(0, 200) || null,
      ativo: previous?.ativo === true
    };
  });
  if (rows.length) {
    const url = new URL(auth.baseUrl + "/rest/v1/anunciantes_lomadee");
    url.searchParams.set("on_conflict", "organization_id");
    const response = await fetch(url, {
      method: "POST",
      headers: restHeaders(auth, "afiliados", { Prefer: "resolution=merge-duplicates,return=minimal" }),
      body: JSON.stringify(rows), signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error("Falha ao persistir anunciantes Lomadee (" + response.status + ").");
  }
}
export async function onRequestGet(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    let advertisers = await loadSaved(auth);
    const refresh = new URL(context.request.url).searchParams.get("refresh") === "true";
    if (!refresh) return json({ ok: true, advertisers });
    const apiKey = String(context.env?.LOMADEE_API_KEY || "").trim();
    if (!apiKey) return json({ ok: true, advertisers, sync_error: "LOMADEE_API_KEY não configurada; lista salva preservada." });
    try {
      await syncSaved(auth, apiKey, advertisers);
      advertisers = await loadSaved(auth);
      return json({ ok: true, advertisers, sincronizado: true });
    } catch (error) {
      return json({ ok: true, advertisers, sync_error: error?.message || "Falha na atualização externa." });
    }
  } catch (error) {
    const message = error?.message || "Falha ao consultar anunciantes Lomadee.";
    return json({ ok: false, error: message }, /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500);
  }
}
export async function onRequestPost(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    const body = await context.request.json();
    const organizationId = String(body?.organization_id || "").trim();
    const nome = String(body?.nome || "").trim().slice(0, 160);
    const dominio = String(body?.dominio || "").trim().toLowerCase().replace(/^www\./, "").slice(0, 200);
    const modoNicho = String(body?.modo_nicho || "filtrar_nicho");\n    if (!organizationId || !nome || typeof body?.ativo !== "boolean") return json({ ok: false, error: "organization_id, nome e ativo são obrigatórios." }, 400);\n    if (!["importar_tudo", "filtrar_nicho"].includes(modoNicho)) return json({ ok: false, error: "modo_nicho inválido." }, 400);
    if (dominio && (!/^[a-z0-9.-]+$/.test(dominio) || dominio.includes(".."))) return json({ ok: false, error: "Domínio inválido." }, 400);
    const url = new URL(auth.baseUrl + "/rest/v1/anunciantes_lomadee");
    url.searchParams.set("on_conflict", "organization_id");
    const response = await fetch(url, {
      method: "POST",
      headers: restHeaders(auth, "afiliados", { Prefer: "resolution=merge-duplicates,return=representation" }),
      body: JSON.stringify({ organization_id: organizationId, nome, dominio: dominio || null, ativo: body.ativo, modo_nicho: modoNicho }),
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error("Falha ao salvar anunciante Lomadee (" + response.status + "): " + detail.slice(0, 180));
    }
    return json({ ok: true });
  } catch (error) {
    const message = error?.message || "Falha ao salvar anunciante Lomadee.";
    return json({ ok: false, error: message }, /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500);
  }
}
