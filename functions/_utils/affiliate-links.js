const LOMADEE_BASE = 'https://api.lomadee.com.br';
export const LOMADEE_CHANNELS = {
  site: '691634bf-c8ec-4f3c-9c5b-4a8029d59603',
  whatsapp: '38370755-e4c4-451a-bcc6-b9e7455f1c98'
};

function hostOf(value) {
  try {
    const raw = String(value || '');
    const normalized = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
    return new URL(normalized).hostname.toLowerCase().replace(/^www\./, '');
  } catch { return ''; }
}

const PADRAO_MAGALU = /magazinevoce\.com\.br|magazineluiza\.com\.br|divulgador\.magalu\.com|maga\.lu|magalu\.vc|magazineadbertolani|\bmagalu\b|\bmagazine\s+luiza\b/i;
export function isMagaluOffer(value = "", context = "") {
  return PADRAO_MAGALU.test(String(value || "") + " " + String(context || ""));
}

function isMagaluDomain(value = "") {
  const host = hostOf(value);
  return /^(?:www\.)?(?:magazinevoce\.com\.br|magazineluiza\.com\.br|maga\.lu|magalu\.vc)$/i.test(host)
    || /^(?:www\.)?divulgador\.magalu\.com$/i.test(host);
}

export function findAwinAdvertiser(urlValue, advertisers = []) {
  const host = hostOf(urlValue);
  if (!host || /(^|\.)awin1\.com$/i.test(host)) return null;
  return advertisers.find((item) => {
    const domain = String(item.displayUrl || '').toLowerCase().replace(/^www\./, '');
    return domain && (host === domain || host.endsWith('.' + domain));
  }) || null;
}

export function buildAwinLink(destination, advertiser, publisherId = '750521') {
  const url = new URL('https://www.awin1.com/cread.php');
  url.searchParams.set('awinmid', String(advertiser.advertiserId));
  url.searchParams.set('awinaffid', String(publisherId));
  url.searchParams.set('ued', String(destination));
  return url.toString();
}

export function isOfficialMercadoLivreAffiliate(value) {
  const raw = String(value || '');
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    if (host === 'meli.la' || host.endsWith('.meli.la')) return true;
    return (host === 'mercadolivre.com.br' || host.endsWith('.mercadolivre.com.br'))
      && url.pathname.includes('/social/deabertolani')
      && url.searchParams.get('matt_tool') === '13296915'
      && url.searchParams.has('ref');
  } catch { return false; }
}

export function tagMercadoLivreUrl(value) {
  const raw = String(value || '').trim();
  if (isOfficialMercadoLivreAffiliate(raw)) return { url: raw, preserved: true, tagged: false };
  const parsed = new URL(raw);
  const host = parsed.hostname.toLowerCase();
  if (!(host === 'mercadolivre.com.br' || host.endsWith('.mercadolivre.com.br'))) {
    throw new Error('URL não pertence ao Mercado Livre.');
  }
  const clean = new URL(parsed.origin + parsed.pathname);
  clean.searchParams.set('matt_word', 'sitedeab');
  clean.searchParams.set('matt_tool', '13296915');
  return { url: clean.toString(), preserved: false, tagged: true };
}

export function isLomadeeShortUrl(value) {
  const host = hostOf(value);
  return host === 'lmdee.link' || host.endsWith('.lmdee.link');
}

export async function createLomadeeShortLink({ url, organizationId, channelId = LOMADEE_CHANNELS.site, apiKey, fetchImpl = fetch }) {
  const key = String(apiKey || '').trim();
  if (!key) return { ok: false, skipped: true, reason: 'LOMADEE_API_KEY não configurada.', url: String(url || '') };
  if (!organizationId) throw new Error('organizationId da marca Lomadee não identificado.');
  if (new URL(String(url)).protocol !== 'https:') throw new Error('A Lomadee exige URL HTTPS para encurtamento.');
  const response = await fetchImpl(LOMADEE_BASE + '/affiliate/shortener/url', {
    method: 'POST',
    headers: { 'x-api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ organizationId, type: 'Custom', url }),
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error('Lomadee shortener HTTP ' + response.status + '.');
  const channels = await response.json();
  const selected = (Array.isArray(channels) ? channels : []).find((item) => String(item.id) === String(channelId));
  const shortUrl = selected?.shortUrls?.find((item) => isLomadeeShortUrl(item));
  if (!shortUrl) throw new Error('A Lomadee não retornou link lmdee.link para o canal configurado ' + channelId + '.');
  return { ok: true, url: shortUrl, channelId: String(channelId) };
}

function decodeLomadeeHtml(value) {
  return String(value || "").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}
function safePublicHttpsUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")
      || /^(?:127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)
      || host === "::1" || host.startsWith("fc") || host.startsWith("fd")) return null;
    return url;
  } catch { return null; }
}
export function cleanLomadeeDestination(value) {
  const url = new URL(String(value));
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_/i.test(key) || /^lmdeetracking$/i.test(key)) url.searchParams.delete(key);
  }
  url.hash = "";
  return url.toString();
}
export async function resolveLomadeeDestination(value, fetchImpl = fetch) {
  let current = safePublicHttpsUrl(value);
  if (!current) throw new Error("URL de origem Lomadee inválida ou insegura.");
  for (let hop = 0; hop < 9; hop += 1) {
    const response = await fetchImpl(current.toString(), {
      method: "GET", redirect: "manual",
      headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": "Mozilla/5.0 (compatible; DEABOffersBot/1.0)" },
      signal: AbortSignal.timeout(12000)
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("Redirecionamento Lomadee sem destino.");
      const next = safePublicHttpsUrl(new URL(location, current).toString());
      if (!next) throw new Error("Redirecionamento Lomadee para destino inseguro.");
      current = next;
      continue;
    }
    if (!response.ok) throw new Error("Destino da oferta respondeu HTTP " + response.status + ".");
    const finalUrl = safePublicHttpsUrl(response.url || current.toString());
    if (!finalUrl || finalUrl.protocol !== "https:") throw new Error("A loja de destino não terminou em HTTPS.");
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    let html = "";
    if (contentType.includes("text/html")) html = (await response.text()).slice(0, 1500000);
    const meta = (key) => {
      for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
        const attr = (name) => tag.match(new RegExp("\\b" + name + "\\s*=\\s*(['\"])(.*?)\\1", "i"))?.[2] || "";
        if ([attr("property"), attr("name")].some((v) => v.toLowerCase() === key)) return decodeLomadeeHtml(attr("content")).trim();
      }
      return "";
    };
    const rawTitle = meta("og:title") || (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
    const title = decodeLomadeeHtml(rawTitle.replace(/<[^>]+>/g, " "))
      .replace(/\s*[|–—·]\s*(?:compre|loja oficial|site oficial).*/i, "")
      .replace(/\s+/g, " ").trim().slice(0, 240);
    const storeMeta = meta("og:site_name") || meta("application-name") || meta("author") || "";
    const host = finalUrl.hostname.replace(/^www\./i, "");
    const domainStore = host.split(".").slice(0, -1).join(" ").replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
    return { url: cleanLomadeeDestination(finalUrl.toString()), title, store: storeMeta || domainStore, domain: host };
  }
  throw new Error("Limite de redirecionamentos Lomadee excedido.");
}
export async function findLomadeeBrand(urlValue, apiKey, fetchImpl = fetch) {
  if (!apiKey) return null;
  const targetHost = hostOf(urlValue);
  for (let page = 1; page <= 60; page += 1) {
    const endpoint = new URL(LOMADEE_BASE + "/affiliate/brands");
    endpoint.searchParams.set("page", String(page));
    endpoint.searchParams.set("limit", "50");
    const response = await fetchImpl(endpoint, {
      headers: { "x-api-key": apiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error("Lomadee brands HTTP " + response.status + ".");
    const payload = await response.json();
    const brands = Array.isArray(payload.data) ? payload.data : [];
    const match = brands.find((brand) => {
      const siteHost = hostOf(brand.site || brand.url || "");
      return siteHost && targetHost && (siteHost === targetHost || targetHost.endsWith("." + siteHost));
    });
    if (match) return match;
    if (!brands.length || page >= Number(payload.pagination?.totalPages || 1)) break;
  }
  return null;
}
export async function findLomadeeOrganization(urlValue, apiKey, fetchImpl = fetch) {
  return (await findLomadeeBrand(urlValue, apiKey, fetchImpl))?.id || null;
}
async function loadAllowedLomadeeAdvertisers(env, fetchImpl = fetch) {
  const baseUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const serviceKey = String(env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!baseUrl || !serviceKey) return [];
  const endpoint = new URL(baseUrl + "/rest/v1/anunciantes_lomadee");
  endpoint.searchParams.set("select", "organization_id,dominio,ativo");
  endpoint.searchParams.set("ativo", "eq.true");
  const response = await fetchImpl(endpoint, {
    headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, Accept: "application/json", "Accept-Profile": "afiliados" },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("Não foi possível carregar a lista de anunciantes permitidos da Lomadee (" + response.status + ").");
  return response.json();
}
function isGenericLomadeeTitle(value) {
  return !String(value || "").trim() || /^(?:oferta|promo[cç][aã]o|produto|loja|oferta lomadee)$/i.test(String(value).trim());
}
function isGenericLomadeeStore(value) {
  return !String(value || "").trim() || /^(?:anunciante lomadee|loja parceira|lomadee)$/i.test(String(value).trim());
}

function allowedRedirectHost(host) {
  const value = String(host || '').toLowerCase();
  return value === 'bit.ly' || value.endsWith('.bit.ly') || value === 'meli.la'
    || value.endsWith('.meli.la') || value === 'mercadolivre.com.br'
    || value.endsWith('.mercadolivre.com.br') || value === 'mercadolivre.com'
    || value.endsWith('.mercadolivre.com');
}

export async function resolveMercadoLivreUrl(value, fetchImpl = fetch) {
  let current;
  try { current = new URL(String(value || '').trim()); }
  catch { throw new Error('URL inválida para Mercado Livre.'); }
  if (!['http:', 'https:'].includes(current.protocol) || !allowedRedirectHost(current.hostname)) {
    throw new Error('Domínio inicial não permitido para desencurtar URL do Mercado Livre.');
  }
  for (let hop = 0; hop < 7; hop += 1) {
    const response = await fetchImpl(current, {
      method: 'GET', redirect: 'manual',
      headers: { Accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(10000)
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location) throw new Error('Redirecionamento sem destino.');
      const next = new URL(location, current);
      if (!['http:', 'https:'].includes(next.protocol) || !allowedRedirectHost(next.hostname)) {
        throw new Error('Redirecionamento para domínio externo bloqueado.');
      }
      current = next;
      continue;
    }
    if (!response.ok) throw new Error('Página Mercado Livre HTTP ' + response.status + '.');
    if (!/(^|\.)mercadolivre\.com\.br$/i.test(current.hostname)) {
      throw new Error('O link não terminou em um domínio oficial do Mercado Livre Brasil.');
    }
    const html = (await response.text()).slice(0, 1500000);
    const meta = (property) => {
      const tags = html.match(/<meta\b[^>]*>/gi) || [];
      for (const tag of tags) {
        const attribute = (name) => tag.match(new RegExp("\\b" + name + "\\s*=\\s*(['\\\"])(.*?)\\1", "i"))?.[2] || "";
        if (attribute("property").toLowerCase() === property || attribute("name").toLowerCase() === property) {
          return attribute("content").replace(/&amp;/g, "&");
        }
      }
      return "";
    };
    const title = meta('og:title') || (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/<[^>]+>/g, '').trim();
    const image = meta('og:image');
    const price = meta('product:price:amount') || meta('og:price:amount')
      || (html.match(/"price"\s*:\s*"?(\d+(?:[.,]\d{1,2})?)"?/i)?.[1] || '');
    return { url: current.toString(), title, image, price };
  }
  throw new Error('Limite de redirecionamentos excedido.');
}

export async function convertDraftAffiliateLinks(drafts, env = {}, request) {
  let advertisers = [];
  try {
    if (env.ASSETS?.fetch && request) {
      const response = await env.ASSETS.fetch(new Request(new URL('/data/lojas-awin.json', request.url)));
      if (response.ok) { const payload = await response.json(); advertisers = Array.isArray(payload.anunciantes) ? payload.anunciantes : []; }
    }
  } catch { /* diretório opcional durante a inicialização */ }
  return Promise.all((drafts || []).map(async (draft) => {
    const original = String(draft.url_afiliado || draft.url_original || '').trim();
    const isMagalu = isMagaluOffer(original, [draft.titulo, draft.anunciante, draft.texto_bruto].join(" "));
    const normalizedDraft = isMagalu ? { ...draft, anunciante: "Magazine Luiza" } : draft;
    if (!original) return normalizedDraft;
    try {
      if (isMagaluDomain(original) && !["awin", "lomadee", "mercadolivre"].includes(draft.rede)) return normalizedDraft;
      const approvedAdvertiser = findAwinAdvertiser(original, advertisers);
      if (approvedAdvertiser) return { ...normalizedDraft, rede: 'awin', anunciante: isMagalu ? "Magazine Luiza" : (draft.anunciante || approvedAdvertiser.name), url_afiliado: buildAwinLink(original, approvedAdvertiser) };
      if (draft.rede === 'awin') { const advertiser = findAwinAdvertiser(original, advertisers); return advertiser ? { ...normalizedDraft, url_afiliado: buildAwinLink(original, advertiser) } : normalizedDraft; }
      if (draft.rede === 'lomadee') {
        const apiKey = String(env.LOMADEE_API_KEY || '').trim();
        if (!apiKey) return null;
        const resolved = await resolveLomadeeDestination(original);
        const brand = await findLomadeeBrand(resolved.url, apiKey);
        if (!brand?.id) return null;
        const allowed = await loadAllowedLomadeeAdvertisers(env);
        const finalHost = hostOf(resolved.url);
        const allowedBrand = allowed.find((item) => {
          const allowedHost = hostOf(item.dominio);
          return String(item.organization_id) === String(brand.id) && item.ativo === true
            && (!allowedHost || finalHost === allowedHost || finalHost.endsWith("." + allowedHost));
        });
        if (!allowedBrand) return null;
        const result = await createLomadeeShortLink({
          url: resolved.url, organizationId: brand.id, apiKey, channelId: LOMADEE_CHANNELS.site
        });
        const brandLabel = String(brand.name || brand.title || "").trim();
        const brandName = isGenericLomadeeStore(brandLabel) ? resolved.store : (brandLabel || resolved.store);
        const pageTitle = isGenericLomadeeTitle(draft.titulo) ? resolved.title : draft.titulo;
        if (!brandName || isGenericLomadeeStore(brandName) || !pageTitle || /^https?:\/\//i.test(pageTitle)) return null;
        return {
          ...normalizedDraft, anunciante: brandName, titulo: pageTitle,
          url_original: resolved.url, url_afiliado: result.url,
          hash_dedup: [draft.rede, brand.id, pageTitle, resolved.url].join("|").toLowerCase()
        };
      }
      if (draft.rede === 'mercadolivre') {
        if (isOfficialMercadoLivreAffiliate(original)) return normalizedDraft;
        const resolved = await resolveMercadoLivreUrl(original);
        const tagged = tagMercadoLivreUrl(resolved.url);
        return { ...normalizedDraft, url_afiliado: tagged.url, imagem_url: draft.imagem_url || resolved.image || null, badge: 'Tag ML aplicada (opcional: substituir por meli.la com ref=)', preco_atual: draft.preco_atual || (resolved.price ? Number(String(resolved.price).replace(',', '.')) : null) };
      }
      return normalizedDraft;
    } catch (error) {
      if (draft.rede === 'lomadee') {
        console.warn("Oferta Lomadee descartada: conversão/validação falhou.", error?.message || error);
        return null;
      }
      return { ...normalizedDraft, link_warning: 'Conversão ' + draft.rede + ' não concluída: ' + (error?.message || 'erro desconhecido') };
    }
  })).then((rows) => rows.filter(Boolean));
}
