import {
  authorizeRequest, json, restHeaders, resolveOfferImage, isValidStoredImage
} from "../_utils/telegram.js";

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

export async function onRequestPost(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {}, { allowCron: true });
    const endpoint = new URL(auth.baseUrl + "/rest/v1/ofertas");
    endpoint.searchParams.set("select", "id,produto_id_externo,origem_chave,titulo,imagem_url,link_afiliado");
    endpoint.searchParams.set("rede", "eq.magalu");
    endpoint.searchParams.set("ativo", "eq.true");
    endpoint.searchParams.set("limit", "100");
    const response = await fetch(endpoint, {
      headers: restHeaders(auth, "afiliados"),
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error("Falha ao consultar ofertas Magalu (" + response.status + ").");
    const rows = await response.json();
    const candidates = (Array.isArray(rows) ? rows : []).filter((row) => {
      const link = String(row.link_afiliado || "");
      return link && !/\/busca\//i.test(link) && !isValidStoredImage(row.imagem_url);
    });
    let atualizados = 0;
    let semImagem = 0;
    const falhas = [];
    for (let offset = 0; offset < candidates.length; offset += 5) {
      const batch = candidates.slice(offset, offset + 5);
      await Promise.all(batch.map(async (row) => {
        try {
          const imagem = await resolveOfferImage({ targetUrl: row.link_afiliado, network: "magalu", networks: [], auth });
          if (!isValidStoredImage(imagem)) {
            semImagem++;
            return;
          }
          if (row.produto_id_externo) {
            await patchRows(auth, "ofertas_fila", {
              rede: "eq.magalu", codigo_externo: "eq." + row.produto_id_externo
            }, { imagem_url: imagem, imagem_origem: "pagina_oferta", anunciante: "Magazine Luiza" });
          }
          await patchRows(auth, "ofertas_curadas", { url_destino: "eq." + row.link_afiliado }, {
            imagem_url: imagem, imagem_tipo: "promocao", anunciante: "Magazine Luiza", updated_at: new Date().toISOString()
          });
          await patchRows(auth, "ofertas", { id: "eq." + row.id }, {
            imagem_url: imagem, anunciante: "Magazine Luiza", atualizado_em: new Date().toISOString()
          });
          atualizados++;
        } catch (error) {
          falhas.push({ titulo: row.titulo, error: error?.message || "Falha ao reprocessar imagem." });
        }
      }));
    }
    return json({ ok: true, candidatos: candidates.length, atualizados, sem_imagem: semImagem, falhas });
  } catch (error) {
    const message = error?.message || "Falha ao reprocessar imagens Magalu.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500;
    return json({ ok: false, error: message }, status);
  }
}
