import { inferirMarca } from "../../shared/brand-utils.mjs";
import { classificarProduto } from "../../shared/product-taxonomy.mjs";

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

function logoFallbackAnunciante(anunciante, link, marca = "", titulo = "") {
  const nome = [anunciante, marca, titulo].join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const marcas = [
    [/\bstanley\b/, "stanley1913.com.br"], [/\bmalwee\b/, "malwee.com.br"], [/\bgazin\b/, "gazin.com.br"],
    [/\bcamisaria\s+colombo\b/, "camisariacolombo.com.br"], [/\blojas\s+colombo\b/, "colombo.com.br"], [/\bkappesberg\b/, "kappesberg.com"], [/\bmobly\b/, "mobly.com.br"], [/\bbritania\b/, "britania.com.br"], [/\bbrastemp\b/, "brastemp.com.br"],
    [/\bcarrefour\b/, "carrefour.com.br"], [/\bkabum\b/, "kabum.com.br"],
    [/\bbelezana\s?web\b|\bbeleza na web\b/, "belezanaweb.com.br"],
    [/\bxiaomi\b|\bredmi\b|\bpoco\b|\bmi\s?brasil\b/, "mi.com"], [/\bcolumbia\b/, "columbiasportswear.com.br"],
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
  const direct = {
    "kappesberg.com": "https://kappesberg.vtexassets.com/assets/vtex.file-manager-graphql/images/fd7a12cf-2a46-4690-9ed3-c9a2eb8d1ba3___6e6ebdc7efc1144ec128539950638d20.png",
    "mobly.com.br": "https://logodownload.org/wp-content/uploads/2020/02/mobly-logo.png",
    "gazin.com.br": "https://www.lomadee.com.br/_next/image?q=75&url=https%3A%2F%2Fcdn.lomadee.com.br%2Flogos%2Fbb109aaa-cf69-45ba-8d0f-c3feb6fe8997%2Flogo&w=512",
    "britania.com.br": "https://logodownload.org/wp-content/uploads/2017/04/britania-logo.png",
    "mi.com": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ae/Xiaomi_logo_%282021-%29.svg/512px-Xiaomi_logo_%282021-%29.svg.png"
  };
  if (direct[domain]) return direct[domain];
  if (domain === "magazineluiza.com.br") return "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical_fundo_claro_b8389d7363.png?w=384&q=75";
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
  let anunciante = text(firstValue(row, ["anunciante", "merchant", "loja", "loja_nome", "merchant_name", "nome_anunciante", "advertiser_name", "anunciante_lomadee", "nome_loja", "store_name"])) || "";
  const linkInformado = text(firstValue(row, ["link_afiliado", "url_afiliado", "link_rastreado", "affiliate_url", "link", "url"]));
  const advertiserDomain = (() => {
    const context = normalizeText([anunciante, titulo, firstValue(row, ["marca", "brand"])].join(" "));
    const known = [
      [/\b(redmi|poco|xiaomi|mi brasil)\b/, "Xiaomi"], [/\bmalwee\b/, "Malwee"], [/\bgazin\b/, "Gazin"],
      [/\bcamisaria\s+colombo\b/, "Camisaria Colombo"], [/\blojas\s+colombo\b/, "Lojas Colombo"],
      [/\bkappesberg\b/, "Kappesberg"], [/\bmobly\b/, "Mobly"], [/\bbritania\b/, "Britânia"],
      [/\bbrastemp\b/, "Brastemp"], [/\bmotorola\b/, "Motorola"], [/\bshopinfo\b/, "Shopinfo"],
      [/\bsamsung\b/, "Samsung"], [/\bmagalu|magazine\s+luiza\b/, "Magazine Luiza"],
      [/\bcarrefour\b/, "Carrefour"], [/\bamazon\b/, "Amazon"], [/\bshopee\b/, "Shopee"]
    ];
    const match = known.find(([pattern]) => pattern.test(context));
    if (match) return match[1];
    try {
      const parsed = new URL(linkInformado), host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      const tracked = parsed.searchParams.get("ued");
      const finalHost = /^(?:awin1?\.com)$/i.test(host) && tracked ? new URL(decodeURIComponent(tracked)).hostname.toLowerCase().replace(/^www\./, "") : host;
      const names = {"mi.com":"Xiaomi","xiaomi.com":"Xiaomi","malwee.com.br":"Malwee","gazin.com.br":"Gazin","camisariacolombo.com.br":"Camisaria Colombo","colombo.com.br":"Lojas Colombo","kappesberg.com":"Kappesberg","mobly.com.br":"Mobly","britania.com.br":"Britânia","brastemp.com.br":"Brastemp","motorola.com.br":"Motorola","shopinfo.com.br":"Shopinfo"};
      return names[finalHost] || "";
    } catch { return ""; }
  })();
  if (/^(?:loja parceira|parceiro|anunciante lomadee|lomadee|awin|deab|rede afiliada)$/i.test(anunciante) && advertiserDomain) anunciante = advertiserDomain;
  if (rede === "magalu" || /magazinevoce\.com\.br|magazineluiza\.com\.br|divulgador\.magalu\.com|maga\.lu|magalu\.vc|magazineadbertolani|\bmagalu\b|\bmagazine\s+luiza\b/i.test([linkInformado, anunciante, titulo].join(" "))) {
    anunciante = "Magazine Luiza";
    if (/(?:magazinevoce\.com\.br|magazineluiza\.com\.br|divulgador\.magalu\.com|maga\.lu|magalu\.vc)/i.test(linkInformado) && (rede === "manual" || rede === "outros")) rede = "magalu";
  }
  const categoria = text(firstValue(row, ["categoria", "category"])) || "Ofertas";
  const precoAtual = numberValue(firstValue(row, ["preco_atual", "preco_promocional", "preco", "price", "valor"]));
  const marca = text(firstValue(row, ["marca", "brand"])) || inferirMarca(titulo, anunciante);
  // grupo_produto é a chave canônica de saída; "grupo" é aceito apenas como alias legado de entrada.
  const grupoInformado = text(firstValue(row, ["grupo_produto", "grupo", "tipo_produto", "product_type"]));
  const taxonomia = classificarProduto({ titulo, descricao: text(firstValue(row, ["descricao", "description", "detalhes"])), categoriaBruta: categoria, marca, loja: anunciante });
  const grupoProduto = grupoInformado || taxonomia.grupo;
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
    imagem_origem: text(firstValue(row, ["imagem_origem", "imagem_tipo", "image_origin"])) || "",
    nome_promocao: text(firstValue(row, ["nome_promocao", "titulo_promocao", "promotion_name", "campaign_name", "offer_title"])) || "",
    titulo_produto: text(firstValue(row, ["titulo_produto", "product_title", "nome_produto", "product_name"])) || "",
    grupo_produto: grupoProduto,
    banner_promocao_url: text(firstValue(row, ["banner_promocao_url", "imagem_promocao_url", "promotion_image_url", "banner_url", "imagem_banner"])) || "",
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
  const apiKey = text(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY || env.SUPABASE_ANON_KEY);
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
    const storeRows = await lerLogosLojas(baseUrl, apiKey);
    return rows.filter(row => row?.ativo === true)
      .map(normalizeSupabaseProduct)
      .map(item => {
        const store = lojaConfigurada(item.anunciante, item.titulo, item.link_afiliado, storeRows);
        const isMagalu = item.rede === "magalu" || /magazinevoce|magazineluiza|magalu/i.test([item.anunciante, item.link_afiliado].join(" "));
        const logoUrl = store?.logo_url || logoFallbackAnunciante(item.anunciante, item.link_afiliado, item.marca, item.titulo) || "";
        const imagemEhLogo = Boolean(logoUrl && item.imagem_url && item.imagem_url === logoUrl);
        return {
          ...item,
          anunciante_original: item.anunciante,
          nome_amigavel: store?.nome_amigavel || (isMagalu ? "Magalu" : ""),
          imagem_origem: imagemEhLogo ? "logo_anunciante" : item.imagem_origem,
          logo_url: logoUrl
        };
      })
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
