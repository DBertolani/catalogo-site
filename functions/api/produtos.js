import { fetchProductsPage, fetchFilterOptions, fetchProductById } from "../_utils/sheets.js";
import { readSupabaseOffers } from "./produtos-v2.js";
const HEADERS = { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };
const normalizar = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
function toLegacyProduct(item) {
  return {
    id: item.id, nome: item.titulo, titulo: item.titulo, marca: item.marca || "",
    preco: Number(item.preco_atual) > 0 ? item.preco_atual : null,
    preco_atual: Number(item.preco_atual) || 0, imagem: item.imagem_url || item.logo_url || "/logo.png",
    imagem_url: item.imagem_url || item.logo_url || "/logo.png", linkAfiliado: item.link_afiliado,
    link_afiliado: item.link_afiliado, lojaParceira: item.anunciante, anunciante: item.anunciante,
    categoria: item.categoria, descricao: item.descricao || "", rede: item.rede,
    badge: item.badge || (Number(item.preco_atual) <= 0 ? "Vitrine promocional" : null),
    permiteSemPreco: Number(item.preco_atual) <= 0
  };
}
function matches(item, filters) {
  const title = normalizar(item.titulo || item.nome), merchant = normalizar(item.anunciante || item.lojaParceira);
  const category = normalizar(item.categoria), brand = normalizar(item.marca);
  const searchable = [title, merchant, category, brand, normalizar(item.rede)].join(" ");
  return (!filters.q || searchable.includes(normalizar(filters.q)))
    && (!filters.store || merchant.includes(normalizar(filters.store)))
    && (!filters.cat || category.includes(normalizar(filters.cat)))
    && (!filters.brand || brand.includes(normalizar(filters.brand)));
}
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: HEADERS });
export async function onRequest(context) {
  const { env, request } = context, url = new URL(request.url);
  const offset = Math.max(0, Number.parseInt(url.searchParams.get("offset") || "0", 10) || 0);
  const limit = Math.min(200, Math.max(1, Number.parseInt(url.searchParams.get("limit") || "50", 10) || 50));
  const filters = { q:(url.searchParams.get("query")||"").trim(), store:(url.searchParams.get("store")||"").trim(), cat:(url.searchParams.get("category")||"").trim(), brand:(url.searchParams.get("brand")||"").trim() };
  try {
    const manual = (await readSupabaseOffers(env)).map(toLegacyProduct);
    if (url.searchParams.has("filters")) {
      const legacy = await fetchFilterOptions(env);
      const stores = new Map((legacy.stores || []).map(value => [normalizar(value), value]));
      const brands = new Map((legacy.brands || []).map(value => [normalizar(value), value]));
      const categories = new Map((legacy.categories || []).map(value => [normalizar(value), value]));
      manual.forEach(item => {
        if (item.lojaParceira) stores.set(normalizar(item.lojaParceira), item.lojaParceira);
        if (item.marca) brands.set(normalizar(item.marca), item.marca);
        if (item.categoria) categories.set(normalizar(item.categoria), item.categoria);
      });
      return json({ stores:[...stores.values()].sort(), brands:[...brands.values()].sort(), categories:[...categories.values()].sort() });
    }
    if (url.searchParams.has("id")) {
      const id = String(url.searchParams.get("id") || ""), found = manual.find(item => String(item.id) === id);
      if (found) return json(found);
      const legacy = await fetchProductById(env, id);
      return legacy ? json(legacy) : json({ error:"Produto não encontrado" }, 404);
    }
    const manualFiltered = manual.filter(item => matches(item, filters));
    const manualPage = manualFiltered.slice(offset, offset + limit), remaining = limit - manualPage.length;
    let legacyPage = { products:[], totalCount:0 };
    if (remaining > 0) {
      legacyPage = await fetchProductsPage(env, { offset:Math.max(0, offset - manualFiltered.length), limit:remaining, ...filters });
    } else {
      const count = await fetchProductsPage(env, { offset:0, limit:1, ...filters });
      legacyPage.totalCount = count.totalCount;
    }
    return json({ total:Number(legacyPage.totalCount || 0) + manualFiltered.length, offset, limit, products:[...manualPage, ...(legacyPage.products || [])] });
  } catch (error) {
    console.error("Erro na API combinada de produtos:", error);
    return json({ error:"Erro interno no servidor ao buscar produtos." }, 500);
  }
}
