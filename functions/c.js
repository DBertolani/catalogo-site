import { onRequest as renderCatalogFilter } from "./catalogo.js";
export async function onRequest(context) {
  const request = context.request, url = new URL(request.url);
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Método não permitido", { status: 405, headers: { Allow: "GET, HEAD" } });
  if (url.hostname.toLowerCase() !== "oi.deab.com.br") return Response.redirect(new URL("/catalogo" + url.search, "https://ofertasincriveis.deab.com.br"), 302);
  return renderCatalogFilter(context);
}