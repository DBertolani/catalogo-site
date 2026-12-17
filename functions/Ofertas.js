import {
  getFilters,
  canonicalFilterUrl,
  buildFilterMetadata,
  rewriteFilterMetadata,
  resolveStoreLogo
} from "./_utils/filter-metadata.js";

const BASE_URL = "https://ofertasincriveis.deab.com.br";
const PAGE_PATH = "/Ofertas";

export async function onRequest(context) {
  const { request, env = {} } = context;
  const url = new URL(request.url);

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Método não permitido", {
      status: 405,
      headers: { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" }
    });
  }

  const filters = getFilters(url);
  const canonicalUrl = canonicalFilterUrl(PAGE_PATH, filters);
  if (url.hostname.toLowerCase() === "oi.deab.com.br") {
    return Response.redirect(canonicalUrl, 301);
  }

  const templateUrl = new URL("/Ofertas.html", BASE_URL);
  const asset = await env.ASSETS.fetch(new Request(templateUrl, {
    method: "GET",
    headers: request.headers
  }));
  if (!asset.ok) return asset;

  if (!Object.keys(filters).length) {
    return new Response(request.method === "HEAD" ? null : asset.body, {
      status: asset.status,
      headers: new Headers(asset.headers)
    });
  }

  const metadata = buildFilterMetadata(filters);
  const logoName = filters.loja || filters.marca || filters.categoria || filters.q;
  const image = await resolveStoreLogo(env, logoName);
  const html = rewriteFilterMetadata(await asset.text(), {
    ...metadata,
    image,
    url: canonicalUrl
  });

  return new Response(request.method === "HEAD" ? null : html, {
    status: asset.status,
    headers: new Headers(asset.headers)
  });
}
