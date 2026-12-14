// API pública opcional: retorna apenas ofertas curadas ativas com a chave anon.
const CACHE = { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" };
const json = (data) => new Response(JSON.stringify(data), {
  headers: { "Content-Type": "application/json; charset=utf-8", ...CACHE }
});

export async function onRequestGet(context) {
  const env = context?.env || {};
  const baseUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const anonKey = String(env.SUPABASE_ANON_KEY || "").trim();
  if (!baseUrl || !anonKey) return json({ ok: true, itens: [], fonte: "json-estatico" });

  try {
    const endpoint = new URL(baseUrl + "/rest/v1/ofertas_curadas");
    endpoint.searchParams.set("select", "codigo_publico,rede,anunciante,titulo,descricao,categoria,cupom,preco_original,preco_atual,validade_ate,url_destino,imagem_url,imagem_tipo,enquadramento_imagem,fixar_topo,ordem_manual,ativo,updated_at");
    endpoint.searchParams.set("ativo", "eq.true");
    endpoint.searchParams.set("order", "fixar_topo.desc,ordem_manual.asc,updated_at.desc");
    endpoint.searchParams.set("limit", "200");
    const response = await fetch(endpoint, {
      headers: {
        apikey: anonKey,
        Authorization: "Bearer " + anonKey,
        Accept: "application/json",
        "Accept-Profile": "afiliados"
      }
    });
    if (!response.ok) {
      console.warn("Curadoria Supabase indisponível; mantendo JSON estático. HTTP " + response.status);
      return json({ ok: true, itens: [], fonte: "json-estatico" });
    }
    const rows = await response.json();
    let logos = {};
    try {
      const configUrl = new URL(baseUrl + "/rest/v1/config_redes");
      configUrl.searchParams.set("select", "rede,logo_url");
      configUrl.searchParams.set("ativo", "eq.true");
      const configResponse = await fetch(configUrl, { headers: { apikey: anonKey, Authorization: "Bearer " + anonKey, Accept: "application/json", "Accept-Profile": "afiliados" } });
      if (configResponse.ok) {
        const configRows = await configResponse.json();
        logos = Object.fromEntries((Array.isArray(configRows) ? configRows : []).map((item) => [item.rede, item.logo_url]).filter((item) => item[1]));
      }
    } catch { /* logos são um fallback opcional */ }
    const itens = Array.isArray(rows) ? rows.filter((row) => row?.ativo === true).map((row) => ({
      id: row.codigo_publico,
      codigo_publico: row.codigo_publico,
      rede: row.rede,
      anunciante: row.anunciante,
      titulo: row.titulo,
      descricao: row.descricao,
      categoria: row.categoria,
      cupom: row.cupom,
      preco_original: row.preco_original,
      preco_atual: row.preco_atual,
      validade_ate: row.validade_ate,
      link_afiliado: row.url_destino,
      imagem_url: row.imagem_url || logos[row.rede] || "https://ofertasincriveis.deab.com.br/logo.png",
      logo_url: logos[row.rede] || "",
      imagem_tipo: row.imagem_tipo,
      enquadramento_imagem: row.enquadramento_imagem,
      fixar_topo: row.fixar_topo === true,
      ordem_manual: row.ordem_manual,
      atualizado_em: row.updated_at
    })) : [];
    return json({ ok: true, itens, fonte: itens.length ? "supabase-curadas" : "json-estatico" });
  } catch (error) {
    console.warn("Falha opcional ao consultar ofertas curadas:", error?.message || error);
    return json({ ok: true, itens: [], fonte: "json-estatico" });
  }
}
