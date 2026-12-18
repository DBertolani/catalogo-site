import { gerarCodigoPublico } from "../../admin/telegram-parser.mjs";
import catalogUtils from "../../shared/catalog-utils.js";

const REDES = new Set(["awin", "magalu", "lomadee", "shopee", "mercadolivre", "amazon", "outros"]);
const GENERIC_STORE = /^(?:loja parceira|lomadee|awin|parceiro|rede afiliada|nao informado|não informado|anunciante lomadee)$/i;
const GENERIC_TITLE = /^(?:oferta|ofertas|produto|promo[cç][aã]o|cupom|vitrine)(?:\s+(?:telegram|mercado livre|magalu))?$/i;

export function autoPublishTelegramEnabled(value) {
  return ["true", "1"].includes(String(value ?? "").trim());
}
export function normalizarUrlPublicacao(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (url.protocol !== "https:" || url.username || url.password) return "";
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    return url.toString();
  } catch { return ""; }
}
export function validarRascunhoAutoPublicacao(row = {}, now = Date.now()) {
  const errors = [];
  const rede = String(row.rede || "").trim().toLowerCase();
  const anunciante = String(row.anunciante || "").trim();
  const titulo = String(row.titulo || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  const link = normalizarUrlPublicacao(row.url_afiliado || row.url_original || row.url_destino);
  const cupom = String(row.cupom || "").trim();
  const vitrine = /vitrine/i.test(String(row.badge || "")) || (Array.isArray(row.codigos_produto) && row.codigos_produto.length >= 2);
  const produtoIndividual = !vitrine && (Number(row.preco_atual) > 0 || row.codigo_externo || row.produto_id_externo);
  if (!REDES.has(rede)) errors.push("Rede ausente ou não reconhecida.");
  if (!anunciante || GENERIC_STORE.test(anunciante)) errors.push("Anunciante ausente ou genérico.");
  if (!titulo || GENERIC_TITLE.test(titulo) || titulo.length < 8 || /^https?:\/\//i.test(titulo)) errors.push("Título ausente ou genérico.");
  if (!link) errors.push("Link afiliado HTTPS inválido.");
  if (!cupom && !vitrine && !(Number(row.preco_atual) > 0)) errors.push("Produto individual sem preço atual válido.");
  if (produtoIndividual && !(Number(row.preco_atual) > 0)) errors.push("Produto individual sem preço atual válido.");
  if (cupom && !link) errors.push("Cupom sem URL válida.");
  if (vitrine && (!link || !Array.isArray(row.codigos_produto) || row.codigos_produto.length < 2)) errors.push("Vitrine sem códigos e URL válidos.");
  const expiraEm = String(row.expira_em || "").trim() || new Date(now + 48 * 60 * 60 * 1000).toISOString();
  const expiraTimestamp = Date.parse(expiraEm);
  if (!Number.isFinite(expiraTimestamp) || expiraTimestamp <= now) errors.push("Expiração operacional inválida ou vencida.");
  if (row.validade_ate) {
    const date = String(row.validade_ate).slice(0, 10);
    const civil = Date.parse(date + "T23:59:59.999-03:00");
    const calendarDate = new Date(date + "T12:00:00-03:00");
    const validCalendarDate = Number.isFinite(calendarDate.getTime()) && calendarDate.toISOString().slice(0, 10) === date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !validCalendarDate || !Number.isFinite(civil) || catalogUtils.ofertaExpirada({ validade_ate: date }, now)) {
      errors.push("Validade civil inválida ou vencida.");
    }
  }
  return { ok: errors.length === 0, errors, link, expiraEm, rede };
}

async function requestRest(auth, path, options = {}, fetchImpl = fetch) {
  const headers = {
    apikey: auth.serviceKey, Authorization: "Bearer " + auth.serviceKey,
    Accept: "application/json", "Content-Type": "application/json",
    "Accept-Profile": "afiliados", "Content-Profile": "afiliados"
  };
  if (options.prefer) headers.Prefer = options.prefer;
  const response = await fetchImpl(new URL(auth.baseUrl + "/rest/v1/" + path), {
    method: options.method || "GET", headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error("Supabase " + (options.method || "GET") + " falhou (HTTP " + response.status + ")" + (detail ? ": " + detail.slice(0, 140) : "."));
  }
  if (response.status === 204) return [];
  const text = await response.text().catch(() => "");
  if (!text) return [];
  try { return JSON.parse(text); } catch { return []; }
}
const sameOrigin = (row, origin) => String(row?.origem_chave || "") === String(origin || "");
const sameUrl = (row, link) => normalizarUrlPublicacao(row?.url_destino || row?.link_afiliado) === link;
const activeNow = (row, now) => row?.ativo === true && !catalogUtils.ofertaExpirada(row, now);

async function readActive(auth, table, fetchImpl) {
  return requestRest(auth, table + "?select=*&ativo=eq.true&limit=5000", {}, fetchImpl);
}
function curatedPayload(row, valid, codigoPublico) {
  return {
    codigo_publico: row.codigo_publico || codigoPublico, origem_chave: row.origem_chave,
    rede: valid.rede, anunciante: String(row.anunciante).trim(), titulo: String(row.titulo).trim(),
    marca: row.marca || null, descricao: row.descricao || null, categoria: row.categoria || null,
    cupom: row.cupom || null, preco_original: row.preco_original ?? null,
    preco_atual: Number(row.preco_atual) > 0 ? Number(row.preco_atual) : null,
    validade_de: row.validade_de || null, validade_ate: row.validade_ate || null,
    expira_em: valid.expiraEm, url_destino: valid.link, imagem_url: row.imagem_url || null,
    imagem_tipo: row.imagem_origem || "nenhuma", enquadramento_imagem: row.enquadramento_imagem || "contain",
    fixar_topo: false, ordem_manual: 100, ativo: true, updated_at: new Date().toISOString()
  };
}

export async function autoPublicarRascunhosTelegram({ auth, identities = [], networks = [], now = Date.now(), syncPublishedOffer, fetchImpl = fetch }) {
  const origins = [...new Set(identities.map(item => String(item?.origem_chave || "").trim()).filter(Boolean))];
  const hashes = [...new Set(identities.map(item => String(item?.hash_dedup || "").trim()).filter(Boolean))];
  const summary = { auto_published: 0, kept_pending: 0, auto_publish_errors: [] };
  if (!origins.length && !hashes.length) return summary;
  const filters = [];
  if (origins.length) filters.push("origem_chave.in.(" + origins.map(value => JSON.stringify(value)).join(",") + ")");
  if (hashes.length) filters.push("hash_dedup.in.(" + hashes.map(value => JSON.stringify(value)).join(",") + ")");
  const pending = await requestRest(auth, "ofertas_fila?select=*&status=eq.pendente&or=(" + filters.join(",") + ")&limit=200", {}, fetchImpl);
  const rows = (Array.isArray(pending) ? pending : []).filter(row => origins.includes(String(row.origem_chave || "")) || hashes.includes(String(row.hash_dedup || "")));
  if (!rows.length) return summary;
  const [curated, published] = await Promise.all([readActive(auth, "ofertas_curadas", fetchImpl), readActive(auth, "ofertas", fetchImpl)]);
  const curatedRows = Array.isArray(curated) ? curated : [];
  const publicRows = Array.isArray(published) ? published : [];

  for (const row of rows) {
    try {
      const valid = validarRascunhoAutoPublicacao(row, now);
      if (!valid.ok) throw new Error(valid.errors.join(" "));
      const allActive = [...curatedRows, ...publicRows].filter(item => activeNow(item, now));
      const sameOriginCurated = curatedRows.some(item => activeNow(item, now) && sameOrigin(item, row.origem_chave));
      const sameOriginPublic = publicRows.some(item => activeNow(item, now) && sameOrigin(item, row.origem_chave));
      if (allActive.some(item => !sameOrigin(item, row.origem_chave) && sameUrl(item, valid.link))) {
        throw new Error("URL já publicada em outra oferta vigente.");
      }
      if (sameOriginPublic && !sameOriginCurated) throw new Error("Oferta pública existente sem curadoria correspondente.");
      const code = await gerarCodigoPublico({ ...row, url_destino: valid.link });
      if (!sameOriginCurated) {
        await requestRest(auth, "ofertas_curadas?on_conflict=origem_chave", {
          method: "POST", body: curatedPayload(row, valid, code),
          prefer: "resolution=merge-duplicates,return=representation"
        }, fetchImpl);
      }
      const verifiedCurated = await requestRest(auth,
        "ofertas_curadas?select=id,origem_chave,ativo&origem_chave=eq." + encodeURIComponent(row.origem_chave) + "&ativo=eq.true&limit=1", {}, fetchImpl);
      if (!Array.isArray(verifiedCurated) || !verifiedCurated.some(item => sameOrigin(item, row.origem_chave) && item.ativo === true)) {
        throw new Error("Gravação em ofertas_curadas não confirmada.");
      }
      const network = networks.find(item => String(item.rede || "").toLowerCase() === valid.rede) || {};
      await syncPublishedOffer(auth, { ...row, url_afiliado: valid.link, expira_em: valid.expiraEm }, network);
      const verifiedPublic = await requestRest(auth,
        "ofertas?select=id,origem_chave,ativo&origem_chave=eq." + encodeURIComponent(row.origem_chave) + "&ativo=eq.true&limit=1", {}, fetchImpl);
      if (!Array.isArray(verifiedPublic) || !verifiedPublic.some(item => sameOrigin(item, row.origem_chave) && item.ativo === true)) {
        throw new Error("Gravação em afiliados.ofertas não confirmada.");
      }
      const updated = await requestRest(auth, "ofertas_fila?id=eq." + encodeURIComponent(row.id) + "&status=eq.pendente", {
        method: "PATCH", body: { status: "aprovada" }, prefer: "return=representation"
      }, fetchImpl);
      if (!Array.isArray(updated) || !updated.some(item => String(item.id) === String(row.id) && item.status === "aprovada")) {
        const check = await requestRest(auth, "ofertas_fila?select=id,status&id=eq." + encodeURIComponent(row.id) + "&limit=1", {}, fetchImpl);
        if (!Array.isArray(check) || !check.some(item => String(item.id) === String(row.id) && item.status === "aprovada")) {
          throw new Error("Aprovação da fila não confirmada.");
        }
      }
      summary.auto_published++;
    } catch (error) {
      summary.kept_pending++;
      const safeMessage = String(error?.message || "Falha na publicação automática.")
        .replace(/Bearer\\s+[^\\s,;]+/gi, "Bearer [redigido]")
        .replace(/(?:service_role|service key|api[_ -]?key|token|secret)[^,;]*/gi, "[credencial redigida]")
        .slice(0, 180);
      summary.auto_publish_errors.push("Fila " + (row.id || "sem ID") + ": " + safeMessage);
    }
  }
  return summary;
}


function mensagemAutoPublishSegura(error) {
  return String(error?.message || "Falha na publicação automática.")
    .replace(/Bearer\\s+[^\\s,;]+/gi, "Bearer [redigido]")
    .replace(/(?:service_role|service key|api[_ -]?key|token|secret)[^,;]*/gi, "[credencial redigida]")
    .slice(0, 180);
}

// A publicação é complementar à coleta: falhas nela nunca devem converter uma importação
// bem-sucedida em HTTP 500 nem alterar a situação pendente dos rascunhos.
export async function autoPublicarRascunhosTelegramSeguro(options, draftsProcessed = 0) {
  try {
    return await autoPublicarRascunhosTelegram(options);
  } catch (error) {
    const message = mensagemAutoPublishSegura(error);
    console.error("Falha isolada na auto-publicação do Telegram:", message);
    return {
      auto_published: 0,
      kept_pending: Math.max(0, Number(draftsProcessed) || 0),
      auto_publish_errors: [message]
    };
  }
}
