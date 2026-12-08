// Cloudflare Pages Function — catálogo híbrido estático Awin + curadoria Supabase v2.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};
const CACHE = { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" };
const BLOCK_SIZE = 1000;
const MAX_LIMIT = 100;
const SUPABASE_PAGE_SIZE = 1000;
const SUPABASE_MAX_ROWS = 5000;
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
  if (!(Number(item.preco_atual) > 0)) return false;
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
  const rede = text(firstValue(row, ["rede", "network", "plataforma"])) || "manual";
  const anunciante = text(firstValue(row, ["anunciante", "merchant", "loja", "loja_nome", "merchant_name"])) || "DEAB";
  const categoria = text(firstValue(row, ["categoria", "category"])) || "Ofertas";
  const precoAtual = numberValue(firstValue(row, ["preco_atual", "preco_promocional", "preco", "price", "valor"]));
  const precoOriginal = numberValue(firstValue(row, ["preco_original", "preco_de", "preco_anterior", "original_price"]));
  const descontoInformado = numberValue(firstValue(row, ["desconto_percentual", "desconto", "discount_percent"]));
  const desconto = descontoInformado > 0 ? descontoInformado
    : precoOriginal > precoAtual && precoOriginal > 0
      ? Math.round((1 - precoAtual / precoOriginal) * 100) : 0;
  let linkAfiliado = text(firstValue(row, ["link_afiliado", "url_afiliado", "link_rastreado", "affiliate_url", "link", "url"]));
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
    categoria,
    imagem_url: text(firstValue(row, ["imagem_url", "image_url", "imagem", "foto", "thumbnail"])) || "",
    preco_original: precoOriginal || null,
    preco_atual: precoAtual,
    desconto_percentual: desconto,
    comissao_estimada: numberValue(firstValue(row, ["comissao_estimada", "comissao", "commission"])) || null,
    link_afiliado: linkAfiliado,
    sub_id: text(firstValue(row, ["sub_id", "clickref", "subid"])) || "site_ofertas",
    atualizado_em: firstValue(row, ["atualizado_em", "updated_at", "created_at", "data_atualizacao"]) || null
  };
}

async function readSupabaseOffers(env = {}) {
  const baseUrl = text(env.SUPABASE_URL).replace(/\/+$/, "");
  const apiKey = text(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY);
  if (!baseUrl || !apiKey) return [];

  try {
    const endpoint = new URL(baseUrl + "/rest/v1/ofertas");
    endpoint.searchParams.set("select", "*");
    endpoint.searchParams.set("ativo", "eq.true");
    const headers = {
      apikey: apiKey,
      Authorization: "Bearer " + apiKey,
      Accept: "application/json",
      "Accept-Profile": "afiliados",
      "Content-Profile": "afiliados"
    };
    const rows = [];
    for (let offset = 0; offset < SUPABASE_MAX_ROWS; offset += SUPABASE_PAGE_SIZE) {
      const result = await fetch(endpoint.toString(), {
        method: "GET",
        headers: { ...headers, Range: offset + "-" + (offset + SUPABASE_PAGE_SIZE - 1) }
      });
      if (!result.ok) {
        console.warn("Supabase ofertas indisponível; mantendo catálogo estático. HTTP " + result.status);
        return [];
      }
      const page = await result.json();
      if (!Array.isArray(page)) return [];
      rows.push(...page);
      if (page.length < SUPABASE_PAGE_SIZE) break;
    }
    return rows
      .filter((row) => row?.ativo === true)
      .map(normalizeSupabaseProduct)
      .filter((item) => validProduct(item, true));
  } catch (error) {
    console.warn("Falha opcional ao consultar Supabase; usando apenas JSONs estáticos.", error?.message || error);
    return [];
  }
}

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS, ...CACHE }
  });
}

async function readStaticJson(context, assetPath) {
  const assetUrl = new URL(assetPath, context.request.url);
  let result;
  if (context.env?.ASSETS?.fetch) {
    try {
      result = await context.env.ASSETS.fetch(new Request(assetUrl.toString()));
    } catch (error) {
      console.warn("Binding ASSETS indisponível para " + assetPath, error?.message || error);
    }
  }
  if (!result || !result.ok) {
    result = await fetch(assetUrl.toString(), { headers: { Accept: "application/json" } });
  }
  if (!result.ok) throw new Error("Não foi possível ler " + assetPath + " (HTTP " + result.status + ").");
  return result.json();
}

function matchesFilters(item, filters, requireLink = true) {
  if (!validProduct(item, requireLink)) return false;
  const network = normalizeText(item.rede);
  const merchant = normalizeText(item.anunciante);
  const category = normalizeText(item.categoria);
  const searchable = normalizeText([item.titulo, item.anunciante, item.categoria, item.rede].join(" "));
  return (!filters.q || searchable.includes(filters.q))
    && (!filters.rede || network === filters.rede)
    && (!filters.anunciante || merchant.includes(filters.anunciante))
    && (!filters.categoria || category.includes(filters.categoria));
}

function parseBoolean(value) {
  if (value === null) return null;
  return ["1", "true", "sim", "yes"].includes(normalizeText(value));
}

function publicManifest(manifest = {}) {
  return {
    total_itens: Number(manifest.total_itens) || 0,
    total_blocos: Number(manifest.total_blocos) || 0,
    redes_ativas: Array.isArray(manifest.redes_ativas) ? manifest.redes_ativas : [],
    atualizado_em: manifest.atualizado_em || null
  };
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { ...CORS, ...CACHE } });
}

export async function onRequestGet(context) {
  try {
    const url = new URL(context.request.url);
    const params = url.searchParams;
    const rawPage = Number.parseInt(params.get("page") || "1", 10);
    const rawLimit = Number.parseInt(params.get("limit") || params.get("limite") || "24", 10);
    const pagina = Number.isFinite(rawPage) ? Math.max(1, rawPage) : 1;
    const limite = Number.isFinite(rawLimit) ? Math.min(MAX_LIMIT, Math.max(1, rawLimit)) : 24;
    const destaque = parseBoolean(params.get("destaque"));
    const filters = {
      q: normalizeText(params.get("q")),
      rede: normalizeText(params.get("rede")),
      anunciante: normalizeText(params.get("anunciante")),
      categoria: normalizeText(params.get("categoria"))
    };

    const manifesto = await readStaticJson(context, "/data/manifesto-catalogo.json");
    const supabaseItems = await readSupabaseOffers(context.env || {});
    const staticCandidates = [];
    const indice = await readStaticJson(context, "/data/indice-busca.json");
    const categoriasSet = new Set();
    const anunciantesSet = new Set();
    for (const item of indice) {
      if (!validProduct(item, false)) continue;
      if (text(item.categoria)) categoriasSet.add(text(item.categoria));
      if (text(item.anunciante)) anunciantesSet.add(text(item.anunciante));
    }
    for (const item of supabaseItems) {
      if (!validProduct(item, true)) continue;
      if (text(item.categoria)) categoriasSet.add(text(item.categoria));
      if (text(item.anunciante)) anunciantesSet.add(text(item.anunciante));
    }

    if (destaque !== false) {
      const destaques = await readStaticJson(context, "/data/destaques.json");
      for (const item of destaques) {
        if (matchesFilters(item, filters)) staticCandidates.push({ kind: "static-item", item, id: String(item.id) });
      }
    }

    if (destaque !== true) {
      let idsDestaque = null;
      if (destaque === false) {
        const destaques = await readStaticJson(context, "/data/destaques.json");
        idsDestaque = new Set(destaques.map((item) => String(item.id)));
      }
      for (let posicao = 0; posicao < indice.length; posicao += 1) {
        const item = indice[posicao];
        if (idsDestaque?.has(String(item.id))) continue;
        if (!matchesFilters(item, filters, false)) continue;
        staticCandidates.push({ kind: "static-block", id: String(item.id), posicao });
      }
    }

    // A curadoria manual vem primeiro; IDs repetidos não aparecem duas vezes.
    const combinados = [];
    const idsIncluidos = new Set();
    for (const item of supabaseItems) {
      if (!matchesFilters(item, filters)) continue;
      const id = String(item.id);
      if (idsIncluidos.has(id)) continue;
      idsIncluidos.add(id);
      combinados.push({ kind: "supabase", item, id });
    }
    for (const candidate of staticCandidates) {
      if (idsIncluidos.has(candidate.id)) continue;
      idsIncluidos.add(candidate.id);
      combinados.push(candidate);
    }

    const total_encontrados = combinados.length;
    const inicio = (pagina - 1) * limite;
    const selecionados = combinados.slice(inicio, inicio + limite);
    const numerosBloco = [...new Set(selecionados
      .filter((entry) => entry.kind === "static-block")
      .map((entry) => Math.floor(entry.posicao / BLOCK_SIZE) + 1))];
    const blocos = new Map();
    await Promise.all(numerosBloco.map(async (numeroBloco) => {
      const nome = String(numeroBloco).padStart(2, "0");
      const dados = await readStaticJson(context, "/data/blocos/bloco-" + nome + ".json");
      blocos.set(numeroBloco, dados);
    }));

    const itens = selecionados.map((entry) => {
      if (entry.kind !== "static-block") return entry.item;
      const numeroBloco = Math.floor(entry.posicao / BLOCK_SIZE) + 1;
      const posicaoNoBloco = entry.posicao % BLOCK_SIZE;
      return (blocos.get(numeroBloco) || [])[posicaoNoBloco];
    }).filter((item) => item && matchesFilters(item, filters));

    return response({
      ok: true,
      itens,
      total_encontrados,
      pagina,
      limite,
      manifesto: publicManifest(manifesto),
      categorias: [...categoriasSet].sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" })),
      anunciantes: [...anunciantesSet].sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" })),
      fonte: supabaseItems.length ? "hybrid-awin-supabase-v2" : "static-awin-v2"
    });
  } catch (error) {
    console.error("Erro na API do catálogo híbrido:", error?.message || error);
    return response({
      ok: false,
      erro: "Não foi possível consultar o catálogo.",
      detalhe: error?.message || "Erro interno",
      fonte: "static-awin-v2"
    }, 503);
  }
}
