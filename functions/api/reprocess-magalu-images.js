import {
  authorizeRequest, json, restHeaders, resolveOfferImage, isValidStoredImage
} from "../_utils/telegram.js";

const MAGALU_SHORT_HOSTS = new Set(["oi.deab.com.br", "maga.lu", "magalu.vc", "divulgador.magalu.com"]);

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
    const [ofertas, fila] = await Promise.all([
      getRows(auth, "ofertas", "id,produto_id_externo,titulo,imagem_url,link_afiliado", {
        rede: "eq.magalu", ativo: "eq.true", limit: "100"
      }),
      getRows(auth, "ofertas_fila", "id,codigo_externo,titulo,imagem_url,url_afiliado,url_original", {
        rede: "eq.magalu", limit: "100"
      })
    ]);

    const tarefas = new Map();
    const adicionar = (tipo, row) => {
      if (isValidStoredImage(row.imagem_url) || !isMagaluProductCandidate(row)) return;
      const link = String(row.link_afiliado || row.url_afiliado || row.url_original || "").trim();
      const task = tarefas.get(link) || { link, ofertas: [], fila: [] };
      task[tipo].push(row);
      tarefas.set(link, task);
    };
    ofertas.forEach((row) => adicionar("ofertas", row));
    fila.forEach((row) => adicionar("fila", row));

    let atualizados = 0;
    let semImagem = 0;
    const falhas = [];
    const tasks = [...tarefas.values()];
    for (let offset = 0; offset < tasks.length; offset += 5) {
      await Promise.all(tasks.slice(offset, offset + 5).map(async (task) => {
        try {
          const diagnosticos = [];
          const imagem = await resolveOfferImage({ targetUrl: task.link, network: "magalu", networks: [], auth, diagnostics: diagnosticos });
          if (!isValidStoredImage(imagem)) {
            semImagem++;
            falhas.push({
              titulo: task.ofertas[0]?.titulo || task.fila[0]?.titulo || task.link,
              error: diagnosticos[0] || "Nenhuma imagem permanente foi encontrada."
            });
            return;
          }
          const stamp = new Date().toISOString();
          await patchRows(auth, "ofertas_curadas", { url_destino: "eq." + task.link }, {
            imagem_url: imagem, imagem_tipo: "promocao", anunciante: "Magazine Luiza", updated_at: stamp
          });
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
          atualizados++;
        } catch (error) {
          falhas.push({ titulo: task.ofertas[0]?.titulo || task.fila[0]?.titulo || task.link, error: error?.message || "Falha ao reprocessar imagem." });
        }
      }));
    }
    return json({ ok: true, versao: 2, candidatos: tasks.length, atualizados, sem_imagem: semImagem, falhas });
  } catch (error) {
    const message = error?.message || "Falha ao reprocessar imagens Magalu.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500;
    return json({ ok: false, error: message }, status);
  }
}
