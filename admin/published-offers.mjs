export async function persistPublishedOffer(client, { curatedId, publicId, curatedPayload, publicPayload }) {
  if (!curatedId) throw new Error("Identificador da oferta curada ausente.");
  const curatedResult = await client.from("ofertas_curadas").update(curatedPayload).eq("id", curatedId);
  if (curatedResult.error) throw curatedResult.error;
  const warnings = [];
  let espelhoAtualizado = false;
  if (publicId && publicPayload) {
    const publicResult = await client.from("ofertas").update(publicPayload).eq("id", publicId).select("id");
    if (publicResult.error) {
      warnings.push("Falha ao atualizar o espelho em afiliados.ofertas: " + (publicResult.error.message || String(publicResult.error)));
    } else if (!Array.isArray(publicResult.data) || publicResult.data.length === 0) {
      warnings.push("O espelho correspondente não foi encontrado em afiliados.ofertas (0 linhas atualizadas). A curadoria foi salva, mas o catálogo público pode permanecer desatualizado.");
    } else {
      espelhoAtualizado = true;
    }
  } else {
    warnings.push("Esta oferta não possui registro espelhado em afiliados.ofertas. A curadoria foi salva, mas não há espelho público para sincronizar.");
  }
  return { ok: warnings.length === 0, espelhoAtualizado, warnings };
}

export async function removePublishedOffer(client, { curatedId, publicId }) {
  if (!curatedId) throw new Error("Identificador da oferta curada ausente.");
  if (publicId) {
    const publicResult = await client.from("ofertas").delete().eq("id", publicId);
    if (publicResult.error) throw publicResult.error;
  }
  const curatedResult = await client.from("ofertas_curadas").delete().eq("id", curatedId);
  if (curatedResult.error) throw curatedResult.error;
}

export function prepararRascunhoParaPublicacao(row = {}, now = Date.now()) {
  const rede = String(row.rede || "outros").trim().toLowerCase();
  const codigoExterno = String(row.codigo_externo || row.produto_id_externo || row.codigos_produto?.[0] || "").trim();
  const urlAfiliado = String(row.url_afiliado || row.url_original || row.url_destino || "").trim();
  const origemChave = String(row.origem_chave || "").trim()
    || rede + ":manual:" + (codigoExterno || String(row.id || urlAfiliado || row.titulo || "oferta").trim());
  const expiraEm = String(row.expira_em || "").trim()
    || new Date(now + 48 * 60 * 60 * 1000).toISOString();
  return {
    ...row,
    rede,
    codigo_externo: codigoExterno,
    url_afiliado: urlAfiliado,
    descricao: String(row.descricao || row.detalhes || "").trim(),
    origem_chave: origemChave,
    expira_em: expiraEm,
    imagem_origem: row.imagem_origem || "pagina_oferta",
    enquadramento_imagem: row.enquadramento_imagem || "contain",
    codigos_produto: Array.isArray(row.codigos_produto) ? row.codigos_produto : null,
    cupons_adicionais: Array.isArray(row.cupons_adicionais) ? row.cupons_adicionais : null
  };
}

export async function publicarSelecionadosDaFila(rows, publishOne) {
  const resultados = [];
  for (const row of rows || []) {
    try {
      const codigo = await publishOne(row);
      resultados.push({ id: row.id, ok: true, codigo });
    } catch (error) {
      resultados.push({ id: row.id, ok: false, error: error?.message || String(error) });
    }
  }
  return {
    publicados: resultados.filter((item) => item.ok),
    falhas: resultados.filter((item) => !item.ok),
    resultados
  };
}

export async function excluirSelecionadosDaFila(client, ids) {
  const selecionados = [...new Set((ids || []).map((id) => String(id || "").trim()).filter(Boolean))];
  if (!selecionados.length) return 0;
  const result = await client.from("ofertas_fila").delete().in("id", selecionados);
  if (result.error) throw result.error;
  return selecionados.length;
}
