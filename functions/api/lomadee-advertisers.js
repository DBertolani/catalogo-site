import { authorizeRequest, json, restHeaders } from "../_utils/telegram.js";

const API = "https://api.lomadee.com.br";
async function fetchBrands(apiKey) {
  const brands = [];
  for (let page = 1; page <= 60; page++) {
    const url = new URL(API + "/affiliate/brands");
    url.searchParams.set("page", String(page));
    url.searchParams.set("limit", "50");
    const response = await fetch(url, {
      headers: { "x-api-key": apiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(15000)
    });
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
  url.searchParams.set("select", "organization_id,nome,dominio,ativo");
  const response = await fetch(url, {
    headers: restHeaders(auth, "afiliados"),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("Falha ao consultar anunciantes_lomadee (" + response.status + ").");
  return response.json();
}
export async function onRequestGet(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    const apiKey = String(context.env?.LOMADEE_API_KEY || "").trim();
    if (!apiKey) return json({ ok: false, error: "LOMADEE_API_KEY não configurada nas variáveis do Cloudflare Pages." }, 503);
    const [brands, saved] = await Promise.all([fetchBrands(apiKey), loadSaved(auth)]);
    const selected = new Map(saved.map((item) => [String(item.organization_id), item]));
    const advertisers = brands.filter((item) => item?.id).map((item) => {
      const domain = String(item.site || item.url || "").trim()
        .replace(/^https?:\/\//i, "").split("/")[0].toLowerCase().replace(/^www\./, "");
      const stored = selected.get(String(item.id));
      return {
        organization_id: String(item.id),
        nome: String(stored?.nome || item.name || item.title || domain || "Loja Lomadee"),
        dominio: String(stored?.dominio || domain),
        ativo: stored?.ativo === true
      };
    }).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    return json({ ok: true, advertisers });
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
    if (!organizationId || !nome || typeof body?.ativo !== "boolean") {
      return json({ ok: false, error: "organization_id, nome e ativo são obrigatórios." }, 400);
    }
    if (dominio && (!/^[a-z0-9.-]+$/.test(dominio) || dominio.includes(".."))) {
      return json({ ok: false, error: "Domínio inválido." }, 400);
    }
    const url = new URL(auth.baseUrl + "/rest/v1/anunciantes_lomadee");
    url.searchParams.set("on_conflict", "organization_id");
    const response = await fetch(url, {
      method: "POST",
      headers: restHeaders(auth, "afiliados", { Prefer: "resolution=merge-duplicates,return=representation" }),
      body: JSON.stringify({ organization_id: organizationId, nome, dominio: dominio || null, ativo: body.ativo }),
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
