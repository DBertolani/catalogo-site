// API pública opcional: retorna apenas ofertas curadas ativas com a chave anon.
const CACHE = { "Cache-Control": "no-store, max-age=0, must-revalidate" };
function normalizarDestino(value) {
  try {
    const url = new URL(String(value || "").trim());
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    return url.toString();
  } catch { return ""; }
}

const json = (data) => new Response(JSON.stringify(data), {
  headers: { "Content-Type": "application/json; charset=utf-8", ...CACHE }
});

function logoFallbackAnunciante(anunciante, link) {
  const nome = String(anunciante || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const marcas = [
    [/\bstanley\b/, "stanley1913.com.br"], [/\bmalwee\b/, "malwee.com.br"],
    [/\bcarrefour\b/, "carrefour.com.br"], [/\bkabum\b/, "kabum.com.br"],
    [/\bbelezana\s?web\b|\bbeleza na web\b/, "belezanaweb.com.br"],
    [/\bxiaomi\b/, "mibrasil.com.br"], [/\bcolumbia\b/, "columbiasportswear.com.br"],
    [/\bfast\s?shop\b/, "fastshop.com.br"], [/\bsamsung\b/, "samsung.com"],
    [/\bmotorola\b/, "motorola.com.br"], [/\bmagazine\s?luiza\b|\bmagalu\b/, "magazineluiza.com.br"],
    [/\bmercado\s?livre\b/, "mercadolivre.com.br"], [/\bshopee\b/, "shopee.com.br"],
    [/\bamazon\b/, "amazon.com.br"], [/\bapple\b/, "apple.com"],
    [/\belectrolux\b/, "electrolux.com.br"], [/\btramontina\b/, "tramontina.com.br"]
  ];
  let domain = marcas.find(([pattern]) => pattern.test(nome))?.[1] || "";
  if (!domain) {
    try {
      const parsed = new URL(String(link || ""));
      const trackedDomain = parsed.searchParams.get("ued");
      const destination = /^(?:www\.)?awin1?\.com$/i.test(parsed.hostname) && trackedDomain ? new URL(trackedDomain) : parsed;
      const host = destination.hostname.toLowerCase().replace(/^www\./, "");
      if (host && !/(?:awin1?\.com|tidd\.ly|lmdee\.link|bit\.ly|amzn\.to|t\.me|telegram\.me|oi\.deab\.com\.br)/i.test(host)) domain = host;
    } catch {}
  }
  if (!domain) return "";
  if (domain === "magazineluiza.com.br") return "https://companieslogo.com/img/orig/MGLU3.SA-1213db92.png?t=1720244492";
  return "https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://" + domain + "&size=256";
}


export async function onRequestGet(context) {
  const env = context?.env || {};
  const baseUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const anonKey = String(env.SUPABASE_ANON_KEY || "").trim();
  if (!baseUrl || !anonKey) return json({ ok: true, itens: [], fonte: "json-estatico" });

  try {
    const endpoint = new URL(baseUrl + "/rest/v1/ofertas_curadas");
    endpoint.searchParams.set("select", "codigo_publico,origem_chave,rede,anunciante,titulo,marca,descricao,categoria,cupom,preco_original,preco_atual,validade_ate,url_destino,imagem_url,imagem_tipo,enquadramento_imagem,fixar_topo,ordem_manual,ativo,updated_at");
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
    const ordenadas = Array.isArray(rows) ? rows.filter((row) => row?.ativo === true) : [];
    const vistos = new Set();
    const itens = [];
    for (const row of ordenadas) {
      const destino = normalizarDestino(row.url_destino);
      const origem = String(row.origem_chave || "").trim().toLowerCase();
      const identidade = origem ? "origem:" + origem : "";
      const destinoIdentidade = destino ? "url:" + destino : "";
      const codigoIdentidade = "codigo:" + String(row.codigo_publico || "").toLowerCase();
      if ((identidade && vistos.has(identidade)) || (destinoIdentidade && vistos.has(destinoIdentidade))) continue;
      if (identidade) vistos.add(identidade);
      if (destinoIdentidade) vistos.add(destinoIdentidade);
      if (!identidade && !destinoIdentidade && vistos.has(codigoIdentidade)) continue;
      if (!identidade && !destinoIdentidade) vistos.add(codigoIdentidade);
      itens.push({
        id: row.codigo_publico, codigo_publico: row.codigo_publico, origem_chave: row.origem_chave || null,
        rede: row.rede,
        anunciante: row.rede === "magalu" || /magazinevoce\.com\.br|magazineluiza\.com\.br|divulgador\.magalu\.com|maga\.lu|magalu\.vc|magazineadbertolani|\bmagalu\b|\bmagazine\s+luiza\b/i.test([row.anunciante, row.titulo, row.url_destino].join(" "))
          ? "Magazine Luiza" : row.anunciante,
        titulo: row.titulo, marca: row.marca || "", descricao: row.descricao,
        categoria: row.categoria, cupom: row.cupom, preco_original: row.preco_original,
        preco_atual: row.preco_atual, validade_ate: row.validade_ate, link_afiliado: row.url_destino,
        imagem_url: row.imagem_url, logo_url: logos[row.rede] || logoFallbackAnunciante(row.anunciante, row.url_destino) || "", imagem_tipo: row.imagem_tipo,
        enquadramento_imagem: row.enquadramento_imagem, fixar_topo: row.fixar_topo === true,
        ordem_manual: row.ordem_manual, atualizado_em: row.updated_at,
        badge: row.badge || (Number(row.preco_atual) > 0 ? null : "Vitrine promocional")
      });
    }
    return json({ ok: true, itens, fonte: itens.length ? "supabase-curadas" : "json-estatico" });
  } catch (error) {
    console.warn("Falha opcional ao consultar ofertas curadas:", error?.message || error);
    return json({ ok: true, itens: [], fonte: "json-estatico" });
  }
}
