import {
  authorizeRequest, json, restHeaders, resolveOfferImage, isValidStoredImage
} from "../_utils/telegram.js";

const MAGALU_SHORT_HOSTS = new Set(["oi.deab.com.br", "maga.lu", "magalu.vc", "divulgador.magalu.com"]);

export function isValidMagaluProductImage(value) {
  const image = String(value || "").trim();
  return isValidStoredImage(image)
    && !/logo_influ_magalu|ofertasincriveis\.deab\.com\.br\/logo\.png|placeholder|no[-_]?image|telesco\.pe|telegram\.org/i.test(image);
}

export function isMagaluProductCandidate(row = {}) {
  const code = String(row.produto_id_externo || row.codigo_externo || "").trim();
  const link = String(row.link_afiliado || row.url_afiliado || row.url_original || "").trim();
  if (!code || !link) return false;
  try {
    const url = new URL(link);
    if (url.protocol !== "https:" || /\/busca\//i.test(url.pathname)) return false;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (MAGALU_SHORT_HOSTS.has(host)) return url.pathname !== "/";
    return /(?:^|\/)p\/[^/]+\/?$/i.test(url.pathname)
      && /(?:^|\.)magazinevoce\.com\.br$|(?:^|\.)magazineluiza\.com\.br$/i.test(host);
  } catch {
    return false;
  }
}

async function patchRows(auth, table, filters, payload) {
  const endpoint = new URL(auth.baseUrl + "/rest/v1/" + table);
  Object.entries(filters).forEach(([key, value]) => endpoint.searchParams.set(key, value));
  const response = await fetch(endpoint, {
    method: "PATCH",
    headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 180);
    throw new Error("Falha ao atualizar " + table + " (" + response.status + ")" + (detail ? ": " + detail : ""));
  }
}

async function getRows(auth, table, select, filters) {
  const endpoint = new URL(auth.baseUrl + "/rest/v1/" + table);
  endpoint.searchParams.set("select", select);
  Object.entries(filters).forEach(([key, value]) => endpoint.searchParams.set(key, value));
  const response = await fetch(endpoint, {
    headers: restHeaders(auth, "afiliados"),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("Falha ao consultar " + table + " (" + response.status + ").");
  const rows = await response.json();
  return Array.isArray(rows) ? rows : [];
}

export async function onRequestGet(context) {
  try {
    await authorizeRequest(context.request, context.env || {}, { allowCron: true });
    return json({ ok: true, versao: 2 });
  } catch (error) {
    const message = error?.message || "Falha ao verificar reprocessador Magalu.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500;
    return json({ ok: false, error: message }, status);
  }
}

export async function onRequestPost(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {}, { allowCron: true });
    const body = await context.request.json().catch(() => ({}));
    const skipped = new Set(Array.isArray(body.skip) ? body.skip.map(String) : []);
    const candidateFilter = "or.(imagem_url.is.null,imagem_url.eq.,imagem_url.ilike.*logo.png*,imagem_url.ilike.*logo_influ_magalu*,imagem_url.ilike.*placeholder*,imagem_url.ilike.*no-image*,imagem_url.ilike.*no_image*,imagem_url.ilike.*telegram.org*,imagem_url.ilike.*telesco.pe*)";
    const [ofertas, fila] = await Promise.all([
      getRows(auth, "ofertas", "id,produto_id_externo,titulo,imagem_url,link_afiliado", {
        rede: "eq.magalu", ativo: "eq.true", or: candidateFilter.slice(3), order: "id.asc", limit: "100"
      }),
      getRows(auth, "ofertas_fila", "id,codigo_externo,titulo,imagem_url,url_afiliado,url_original,imagem_origem", {
        rede: "eq.magalu", or: candidateFilter.slice(3), order: "id.asc", limit: "100"
      })
    ]);
    const tarefas = new Map();
    const adicionar = (tipo, row) => {
      if (!isMagaluProductCandidate(row) || row.imagem_origem === "sem_imagem_magalu") return;
      const link = String(row.link_afiliado || row.url_afiliado || row.url_original || "").trim();
      if (!link || skipped.has(link)) return;
      const image = String(row.imagem_url || "").trim();
      if (isValidMagaluProductImage(image) && !/telesco\.pe|telegram\.org/i.test(image)) return;
      const task = tarefas.get(link) || { link, ofertas: [], fila: [] };
      task[tipo].push(row);
      tarefas.set(link, task);
    };
    ofertas.forEach((row) => adicionar("ofertas", row));
    fila.forEach((row) => adicionar("fila", row));
    const tasks = [...tarefas.values()];
    const lote = tasks.slice(0, 4);
    let updated = 0;
    let failed = 0;
    const falhas = [];
    for (const task of lote) {
      try {
        const diagnosticos = [];
        const imagem = await resolveOfferImage({ targetUrl: task.link, network: "magalu", networks: [], auth, diagnostics: diagnosticos });
        if (!isValidMagaluProductImage(imagem)) {
          throw new Error(diagnosticos[0] || "Nenhuma imagem permanente foi encontrada.");
        }
        const stamp = new Date().toISOString();
        if (task.ofertas.length) {
          await patchRows(auth, "ofertas_curadas", { url_destino: "eq." + task.link }, {
            imagem_url: imagem, imagem_tipo: "promocao", anunciante: "Magazine Luiza", updated_at: stamp
          });
        }
        for (const row of task.fila) {
          await patchRows(auth, "ofertas_fila", { id: "eq." + row.id }, {
            imagem_url: imagem, imagem_origem: "pagina_oferta", anunciante: "Magazine Luiza"
          });
        }
        for (const row of task.ofertas) {
          await patchRows(auth, "ofertas", { id: "eq." + row.id }, {
            imagem_url: imagem, anunciante: "Magazine Luiza", atualizado_em: stamp
          });
        }
        updated++;
      } catch (error) {
        failed++;
        for (const row of task.fila) {
          if (row.imagem_origem === "telegram_post") continue;
          try { await patchRows(auth, "ofertas_fila", { id: "eq." + row.id }, { imagem_origem: "sem_imagem_magalu" }); }
          catch { /* preserva o diagnóstico principal */ }
        }
        falhas.push({
          titulo: task.ofertas[0]?.titulo || task.fila[0]?.titulo || task.link,
          link: task.link,
          ids: [...task.ofertas.map((row) => row.id), ...task.fila.map((row) => row.id)],
          error: error?.message || "Falha ao reprocessar imagem."
        });
      }
    }
    const remaining = Math.max(0, tasks.length - lote.length);
    const done = tasks.length < 4;
    return json({ ok: true, versao: 2, updated, failed, remaining, done, atualizados: updated, sem_imagem: failed, falhas });
  } catch (error) {
    const message = error?.message || "Falha ao reprocessar imagens Magalu.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500;
    return json({ ok: false, error: message }, status);
  }
}

export const __test = { isMagaluProductCandidate, isValidMagaluProductImage };
