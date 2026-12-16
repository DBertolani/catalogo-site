import { onRequest as renderCatalogFilter } from "./catalogo.js";
const CANONICAL = "https://ofertasincriveis.deab.com.br";
const escapeHtml = value => String(value || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function setMeta(html, pattern, replacement) {
  return pattern.test(html) ? html.replace(pattern, replacement) : html.replace(/<\/head>/i, replacement + "</head>");
}
export async function onRequest(context) {
  const request = context.request, url = new URL(request.url);
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Método não permitido", { status: 405, headers: { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" } });
  const destination = new URL("/catalogo" + url.search, CANONICAL);
  const canonicalRequest = new Request(destination, { method: request.method, headers: request.headers });
  const hasFilter = [...url.searchParams].some(([key, value]) => ["loja", "marca", "categoria", "q"].includes(key) && value.trim());
  let response;
  if (hasFilter) response = await renderCatalogFilter({ ...context, request: canonicalRequest });
  else response = await context.env.ASSETS.fetch(new Request(new URL("/catalogo.html", CANONICAL), { method: request.method, headers: request.headers }));
  if (!response?.ok) return new Response("Catálogo indisponível.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const shortUrl = "https://oi.deab.com.br/c" + url.search;
  let html = await response.text();
  const title = (html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']*)/i) || [])[1] || "Catálogo de Ofertas | DEAB Ofertas Incríveis";
  const description = (html.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']*)/i) || [])[1] || "Encontre ofertas e produtos nas lojas parceiras da DEAB Ofertas Incríveis.";
  const image = (html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']*)/i) || [])[1] || CANONICAL + "/logo.png";
  html = setMeta(html, /<meta\s+property=["']og:url["'][^>]*>/i, '<meta property="og:url" content="' + escapeHtml(shortUrl) + '">');
  html = setMeta(html, /<meta\s+name=["']twitter:card["'][^>]*>/i, '<meta name="twitter:card" content="summary_large_image">');
  html = setMeta(html, /<meta\s+name=["']twitter:title["'][^>]*>/i, '<meta name="twitter:title" content="' + title + '">');
  html = setMeta(html, /<meta\s+name=["']twitter:image["'][^>]*>/i, '<meta name="twitter:image" content="' + image + '">');
  const redirect = '<meta http-equiv="refresh" content="0;url=' + escapeHtml(destination.href) + '"><script>window.location.replace(' + JSON.stringify(destination.href).replace(/</g, "\\u003c") + ');</script>';
  html = html.replace(/<head\b[^>]*>/i, match => match + redirect);
  return new Response(request.method === "HEAD" ? null : html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60, s-maxage=300", "X-Content-Type-Options": "nosniff" }
  });
}