// Cloudflare Pages Function — catálogo estático Awin v2.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};
const CACHE = { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" };
const BLOCK_SIZE = 1000;
const MAX_LIMIT = 100;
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

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS,
      ...CACHE
    }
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

  // Em Pages, os arquivos estáticos ficam fora da rota /api e podem ser
  // consultados pela própria origem quando não há binding ASSETS disponível.
  if (!result || !result.ok) {
    result = await fetch(assetUrl.toString(), {
      headers: { Accept: "application/json" }
    });
  }

  if (!result.ok) {
    throw new Error("Não foi possível ler " + assetPath + " (HTTP " + result.status + ").");
  }
  return result.json();
}

function matchesFilters(item, filters, requireLink = true) {
  if (!validProduct(item, requireLink)) return false;

  const network = normalizeText(item.rede);
  const merchant = normalizeText(item.anunciante);
  const category = normalizeText(item.categoria);
  const searchable = normalizeText([
    item.titulo, item.anunciante, item.categoria, item.rede
  ].join(" "));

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
    let candidatos = [];

    if (destaque === true) {
      const destaques = await readStaticJson(context, "/data/destaques.json");
      candidatos = destaques.filter((item) => matchesFilters(item, filters));
      const total_encontrados = candidatos.length;
      const inicio = (pagina - 1) * limite;
      return response({
        ok: true,
        itens: candidatos.slice(inicio, inicio + limite),
        total_encontrados,
        pagina,
        limite,
        manifesto: publicManifest(manifesto),
        fonte: "static-awin-v2"
      });
    }

    const indice = await readStaticJson(context, "/data/indice-busca.json");
    let idsDestaque = null;
    if (destaque === false) {
      const destaques = await readStaticJson(context, "/data/destaques.json");
      idsDestaque = new Set(destaques.map((item) => String(item.id)));
    }

    for (let posicao = 0; posicao < indice.length; posicao += 1) {
      const item = indice[posicao];
      if (idsDestaque?.has(String(item.id))) continue;
      if (!matchesFilters(item, filters, false)) continue;
      candidatos.push({ id: String(item.id), posicao });
    }

    const total_encontrados = candidatos.length;
    const inicio = (pagina - 1) * limite;
    const selecionados = candidatos.slice(inicio, inicio + limite);
    const numerosBloco = [...new Set(selecionados.map((item) =>
      Math.floor(item.posicao / BLOCK_SIZE) + 1
    ))];

    const blocos = new Map();
    await Promise.all(numerosBloco.map(async (numeroBloco) => {
      const nome = String(numeroBloco).padStart(2, "0");
      const dados = await readStaticJson(context, "/data/blocos/bloco-" + nome + ".json");
      blocos.set(numeroBloco, dados);
    }));

    const itens = selecionados.map((selecionado) => {
      const numeroBloco = Math.floor(selecionado.posicao / BLOCK_SIZE) + 1;
      const posicaoNoBloco = selecionado.posicao % BLOCK_SIZE;
      return (blocos.get(numeroBloco) || [])[posicaoNoBloco];
    }).filter((item) => item && matchesFilters(item, filters));

    return response({
      ok: true,
      itens,
      total_encontrados,
      pagina,
      limite,
      manifesto: publicManifest(manifesto),
      fonte: "static-awin-v2"
    });
  } catch (error) {
    console.error("Erro na API do catálogo estático:", error?.message || error);
    return response({
      ok: false,
      erro: "Não foi possível consultar o catálogo estático.",
      detalhe: error?.message || "Erro interno",
      fonte: "static-awin-v2"
    }, 503);
  }
}
