import { inferirMarca } from "../../shared/brand-utils.mjs";

// Cloudflare Pages Function — catálogo híbrido estático Awin + curadoria Supabase v2.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};
const CACHE = { "Cache-Control": "no-store" };
const SUPABASE_MAX_ROWS = 500;
const ADULT_TERMS = [
  "adulto", "adultos", "erotico", "erotica", "sex shop", "sexy",
  "vibrador", "masturbador", "protesico", "lubrificante intimo",
  "gel intimo", "estimulante sexual", "camisinha", "preservativo",
  "lingerie sensual", "fantasia sensual", "bdsm", "fetish"
];

const normalizeText = (value) => String(value ?? "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .trim();

const text = (value) => String(value ?? "").trim();
const firstValue = (item, keys) => {
  for (const key of keys) {
    if (item?.[key] !== undefined && item[key] !== null && item[key] !== "") return item[key];
  }
  return null;
};
const numberValue = (value) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const parsed = Number(String(value ?? "").replace(/[^0-9,.-]/g, "").replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
};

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


function isAdulto(item = {}) {
  const searchable = [
    item.titulo, item.anunciante, item.categoria, item.rede,
    item.link_afiliado, item.merchant_name, item.product_name
  ].map(normalizeText).join(" ");
  return ADULT_TERMS.some((term) => searchable.includes(term));
}

function validProduct(item = {}, requireLink = true) {
  if (isAdulto(item)) return false;
  if (!text(item.titulo)) return false;
  if (!(Number(item.preco_atual) > 0) && !["Vitrine Magalu", "Vitrine promocional"].includes(text(item.badge))) return false;
  if (!requireLink && !text(item.link_afiliado)) return true;
  try {
    const link = new URL(text(item.link_afiliado));
    return link.protocol === "https:" || link.protocol === "http:";
  } catch {
    return false;
  }
}

function normalizeSupabaseProduct(row = {}) {
  const titulo = text(firstValue(row, ["titulo", "title", "nome", "produto", "product_name"]));
  let rede = text(firstValue(row, ["rede", "network", "plataforma"])) || "manual";
  let anunciante = text(firstValue(row, ["anunciante", "merchant", "loja", "loja_nome", "merchant_name"])) || "DEAB";
  const linkInformado = text(firstValue(row, ["link_afiliado", "url_afiliado", "link_rastreado", "affiliate_url", "link", "url"]));
  if (rede === "magalu" || /magazinevoce\.com\.br|magazineluiza\.com\.br|divulgador\.magalu\.com|maga\.lu|magalu\.vc|magazineadbertolani|\bmagalu\b|\bmagazine\s+luiza\b/i.test([linkInformado, anunciante, titulo].join(" "))) {
    anunciante = "Magazine Luiza";
    if (/(?:magazinevoce\.com\.br|magazineluiza\.com\.br|divulgador\.magalu\.com|maga\.lu|magalu\.vc)/i.test(linkInformado) && (rede === "manual" || rede === "outros")) rede = "magalu";
  }
  const categoria = text(firstValue(row, ["categoria", "category"])) || "Ofertas";
  const precoAtual = numberValue(firstValue(row, ["preco_atual", "preco_promocional", "preco", "price", "valor"]));
  const marca = text(firstValue(row, ["marca", "brand"])) || inferirMarca(titulo, anunciante);
  const precoOriginal = numberValue(firstValue(row, ["preco_original", "preco_de", "preco_anterior", "original_price"]));
  const descontoInformado = numberValue(firstValue(row, ["desconto_percentual", "desconto", "discount_percent"]));
  const desconto = descontoInformado > 0 ? descontoInformado
    : precoOriginal > precoAtual && precoOriginal > 0
      ? Math.round((1 - precoAtual / precoOriginal) * 100) : 0;
  let linkAfiliado = linkInformado;
  if (linkAfiliado) {
    try {
      const parsed = new URL(linkAfiliado);
      const isAwin = normalizeText(rede).includes("awin")
        || /(^|\.)awin1?\.com$/i.test(parsed.hostname);
      if (isAwin) {
        parsed.searchParams.set("clickref", "site_ofertas");
        linkAfiliado = parsed.toString();
      }
    } catch {
      // A validação final descarta URLs inválidas.
    }
  }
  const idOriginal = firstValue(row, ["id", "produto_id", "product_id", "uuid"]);
  const id = text(idOriginal) || "supabase-" + encodeURIComponent(titulo + "|" + linkAfiliado);
  return {
    id,
    rede,
    anunciante,
    titulo,
    marca: marca || null,
    categoria,
    imagem_url: text(firstValue(row, ["imagem_url", "image_url", "imagem", "foto", "thumbnail"])) || "",
    preco_original: precoOriginal || null,
    preco_atual: precoAtual,
    desconto_percentual: desconto,
    comissao_estimada: numberValue(firstValue(row, ["comissao_estimada", "comissao", "commission"])) || null,
    link_afiliado: linkAfiliado,
    sub_id: text(firstValue(row, ["sub_id", "clickref", "subid"])) || "site_ofertas",
    atualizado_em: firstValue(row, ["atualizado_em", "updated_at", "created_at", "data_atualizacao"]) || null,
    expira_em: firstValue(row, ["expira_em"]) || null,
    badge: text(firstValue(row, ["badge", "tipo"])) || (precoAtual <= 0 ? "Vitrine promocional" : null),
    codigos_produto: Array.isArray(row.codigos_produto) ? row.codigos_produto : []
  };
}

export async function readSupabaseOffers(env = {}) {
  const baseUrl = text(env.SUPABASE_URL).replace(/\/+$/, "");
  const apiKey = text(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY);
  if (!baseUrl || !apiKey) return [];
  try {
    const now = new Date().toISOString();
    const rows = [];
    const pageSize = 500;
    for (let offset = 0; offset < 10000; offset += pageSize) {
      const endpoint = new URL(baseUrl + "/rest/v1/ofertas");
      endpoint.searchParams.set("select", "*");
      endpoint.searchParams.set("ativo", "eq.true");
      endpoint.searchParams.set("or", "(expira_em.is.null,expira_em.gt." + now + ")");
      endpoint.searchParams.set("limit", String(pageSize));
      endpoint.searchParams.set("offset", String(offset));
      const result = await fetch(endpoint.toString(), {
        method: "GET",
        headers: {
          apikey: apiKey, Authorization: "Bearer " + apiKey, Accept: "application/json",
          "Accept-Profile": "afiliados", "Content-Profile": "afiliados"
        },
        signal: AbortSignal.timeout(12000)
      });
      if (!result.ok) {
        console.warn("Supabase ofertas indisponível. HTTP " + result.status);
        return [];
      }
      const page = await result.json();
      if (!Array.isArray(page) || !page.length) break;
      rows.push(...page);
      if (page.length < pageSize) break;
    }
    let logos = {};
    try {
      const configUrl = new URL(baseUrl + "/rest/v1/config_redes");
      configUrl.searchParams.set("select", "rede,logo_url");
      configUrl.searchParams.set("ativo", "eq.true");
      const configResponse = await fetch(configUrl, {
        headers: { apikey: apiKey, Authorization: "Bearer " + apiKey, Accept: "application/json", "Accept-Profile": "afiliados" },
        signal: AbortSignal.timeout(8000)
      });
      if (configResponse.ok) {
        const configs = await configResponse.json();
        logos = Object.fromEntries((Array.isArray(configs) ? configs : []).map(item => [item.rede, item.logo_url]).filter(item => item[1]));
      }
    } catch { /* o fallback visual local continua disponível */ }
    return rows.filter(row => row?.ativo === true)
      .map(normalizeSupabaseProduct)
      .map(item => ({ ...item, logo_url: logos[item.rede] || logoFallbackAnunciante(item.anunciante, item.link_afiliado) || "" }))
      .filter(item => validProduct(item, true));
  } catch (error) {
    console.warn("Falha opcional ao consultar Supabase.", error?.message || error);
    return [];
  }
}

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS, ...CACHE }
  });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { ...CORS, ...CACHE } });
}

export async function onRequestGet(context) {
  try {
    const itens = await readSupabaseOffers(context.env || {});
    return response({
      ok: true,
      itens,
      total_encontrados: itens.length,
      fonte: itens.length ? "supabase-manual-v2" : "static-awin-v2"
    });
  } catch (error) {
    // A API manual nunca deve impedir o catálogo estático de funcionar.
    console.error("Falha inesperada na API de ofertas manuais:", error?.message || error);
    return response({
      ok: true,
      itens: [],
      total_encontrados: 0,
      fonte: "static-awin-v2"
    });
  }
}
