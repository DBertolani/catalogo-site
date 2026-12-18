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
function chaveLoja(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "");
}
function lojaConfigurada(anunciante, titulo, link, rows = []) {
  const exact = chaveLoja(anunciante);
  const context = chaveLoja([anunciante, titulo, link].join(" "));
  const aliases = [];
  if (/xiaomi|redmi|poco|mibrasil|dlcomercio/.test(context)) aliases.push("dlcomercioeindustriadeprodutoseletronicoslt");
  if (/magalu|magazinevoce|magazineluiza/.test(context)) aliases.push("magazineluiza");
  return rows.find(row => [row.anunciante_chave, row.anunciante_nome, row.nome_amigavel]
    .some(value => chaveLoja(value) === exact && exact))
    || rows.find(row => aliases.some(alias => [row.anunciante_chave, row.anunciante_nome, row.nome_amigavel]
      .some(value => { const key = chaveLoja(value); return key && (key.includes(alias) || alias.includes(key)); }))) || null;
}
async function lerLogosLojas(baseUrl, apiKey) {
  try {
    const endpoint = new URL(baseUrl + "/rest/v1/lojas_logos");
    endpoint.searchParams.set("select", "anunciante_chave,anunciante_nome,nome_amigavel,logo_url");
    endpoint.searchParams.set("limit", "500");
    const response = await fetch(endpoint, { headers: {
      apikey: apiKey, Authorization: "Bearer " + apiKey, Accept: "application/json",
      "Accept-Profile": "afiliados"
    }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) return [];
    const rows = await response.json();
    return Array.isArray(rows) ? rows : [];
  } catch { return []; }
}

export function filtrarOfertasVigentes(rows, agora = Date.now()) {
  return (Array.isArray(rows) ? rows : []).filter((row) => {
    if (row?.ativo !== true) return false;
    if (row.expira_em) {
      const operacional = Date.parse(row.expira_em);
      if (Number.isFinite(operacional) && operacional <= agora) return false;
    }
    if (row.validade_ate) {
      const civil = Date.parse(String(row.validade_ate).slice(0, 10) + "T23:59:59.999-03:00");
      if (Number.isFinite(civil) && civil <= agora) return false;
    }
    return true;
  });
}

function isValidTelegramImageUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    return url.protocol === "https:" && /^cdn\d+\.telesco\.pe$/i.test(url.hostname);
  } catch { return false; }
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
  if (domain === "magazineluiza.com.br") return "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical_fundo_claro_b8389d7363.png?w=384&q=75";
  return "https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://" + domain + "&size=256";
}


export async function onRequestGet(context) {
  const env = context?.env || {};
  const baseUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const anonKey = String(env.SUPABASE_ANON_KEY || "").trim();
  const storeApiKey = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY || anonKey).trim();
  if (!baseUrl || !anonKey) return json({ ok: true, itens: [], fonte: "json-estatico" });

  try {
    const endpoint = new URL(baseUrl + "/rest/v1/ofertas_curadas");
    endpoint.searchParams.set("select", "codigo_publico,origem_chave,rede,anunciante,titulo,marca,descricao,categoria,cupom,preco_original,preco_atual,validade_de,validade_ate,expira_em,url_destino,imagem_url,imagem_tipo,enquadramento_imagem,fixar_topo,ordem_manual,ativo,updated_at");
    endpoint.searchParams.set("ativo", "eq.true");
    const nowUtc = new Date().toISOString();
    endpoint.searchParams.set("or", "(expira_em.is.null,expira_em.gt." + nowUtc + ")");
    endpoint.searchParams.set("order", "fixar_topo.desc,ordem_manual.asc,updated_at.desc");
    endpoint.searchParams.set("limit", "200");
    const [response, storeRows] = await Promise.all([
      fetch(endpoint, {
        headers: {
          apikey: anonKey,
          Authorization: "Bearer " + anonKey,
          Accept: "application/json",
          "Accept-Profile": "afiliados"
        }
      }),
      lerLogosLojas(baseUrl, storeApiKey)
    ]);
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
    const ordenadas = filtrarOfertasVigentes(rows, Date.now());
    // Consulta única e restrita às origens já publicadas; nenhum campo interno da fila sai do servidor.
    const origins = [...new Set(ordenadas.map(row => String(row.origem_chave || "").trim()).filter(Boolean))];
    const telegramByOrigin = new Map();
    if (origins.length && storeApiKey) {
      try {
        const queueUrl = new URL(baseUrl + "/rest/v1/ofertas_fila");
        queueUrl.searchParams.set("select", "origem_chave,imagem_url,imagem_origem");
        queueUrl.searchParams.set("origem_chave", "in.(" + origins.map(value => JSON.stringify(value)).join(",") + ")");
        queueUrl.searchParams.set("imagem_origem", "eq.telegram_post");
        queueUrl.searchParams.set("limit", String(Math.min(200, origins.length * 3)));
        const queueResponse = await fetch(queueUrl, { headers: {
          apikey: storeApiKey, Authorization: "Bearer " + storeApiKey, Accept: "application/json",
          "Accept-Profile": "afiliados"
        } });
        if (queueResponse.ok) {
          const queueRows = await queueResponse.json();
          for (const queueRow of Array.isArray(queueRows) ? queueRows : []) {
            const key = String(queueRow.origem_chave || "").trim().toLowerCase();
            if (!key || !isValidTelegramImageUrl(queueRow.imagem_url)) continue;
            if (!telegramByOrigin.has(key)) telegramByOrigin.set(key, queueRow.imagem_url);
          }
        } else {
          console.warn("Imagem Telegram da fila indisponível. HTTP " + queueResponse.status);
        }
      } catch (error) {
        console.warn("Falha opcional ao consultar imagens Telegram publicadas:", error?.message || error);
      }
    }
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
      const store = lojaConfigurada(row.anunciante, row.titulo, row.url_destino, storeRows);
      const isMagalu = row.rede === "magalu" || /magazinevoce\.com\.br|magazineluiza\.com\.br|divulgador\.magalu\.com|maga\.lu|magalu\.vc|magazineadbertolani|\bmagalu\b|\bmagazine\s+luiza\b/i.test([row.anunciante, row.titulo, row.url_destino].join(" "));
      const friendlyName = store?.nome_amigavel || (isMagalu ? "Magalu" : row.anunciante);
      const storeLogo = store?.logo_url || (isMagalu ? logoFallbackAnunciante("Magalu", row.url_destino) : "");
      const telegramImage = telegramByOrigin.get(origem);
      const currentImageType = String(row.imagem_tipo || "").toLowerCase();
      const currentImageUrl = String(row.imagem_url || "");
      const currentIsFallbackLogo = ["logo_anunciante", "logo_deab"].includes(currentImageType)
        || /logo_influ_magalu/i.test(currentImageUrl)
        || (currentImageUrl && storeLogo && normalizarDestino(currentImageUrl) === normalizarDestino(storeLogo));
      const selectedImage = telegramImage && (!currentImageUrl || currentIsFallbackLogo) ? telegramImage : currentImageUrl;
      const selectedImageType = selectedImage === telegramImage && telegramImage ? "telegram_post" : row.imagem_tipo;
      itens.push({
        id: row.codigo_publico, codigo_publico: row.codigo_publico, origem_chave: row.origem_chave || null,
        rede: row.rede,
        anunciante: friendlyName, anunciante_original: row.anunciante, nome_amigavel: store?.nome_amigavel || (isMagalu ? "Magalu" : ""),
        titulo: row.titulo, marca: row.marca || "", descricao: row.descricao,
        categoria: row.categoria, cupom: row.cupom, preco_original: row.preco_original,
        preco_atual: row.preco_atual, validade_de: row.validade_de, validade_ate: row.validade_ate, expira_em: row.expira_em, link_afiliado: row.url_destino,
        imagem_url: selectedImage, logo_url: storeLogo || logos[row.rede] || logoFallbackAnunciante(row.anunciante, row.url_destino) || "", imagem_tipo: selectedImageType,
        enquadramento_imagem: selectedImageType === "telegram_post" || ["logo_anunciante", "logo_deab"].includes(String(selectedImageType || "").toLowerCase())
          ? "contain" : (row.enquadramento_imagem || "contain"), fixar_topo: row.fixar_topo === true,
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
