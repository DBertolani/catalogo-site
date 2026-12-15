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

function advertiserDomains(item) {
  const values = [
    item.displayUrl, item.display_url, ...(Array.isArray(item.dominios_validos) ? item.dominios_validos : []),
    ...(Array.isArray(item.validDomains) ? item.validDomains.map((entry) => entry?.domain || entry) : [])
  ];
  return [...new Set(values.map((value) => {
    const raw = String(value || "").trim().replace(/^\*\./, "");
    return hostOf(raw);
  }).filter(Boolean))];
}
export function findAwinAdvertiser(urlValue, advertisers = [], advertiserId = "") {
  const host = hostOf(urlValue);
  const id = String(advertiserId || "").trim();
  return advertisers.find((item) => {
    const itemId = String(item.advertiser_id ?? item.advertiserId ?? item.id ?? "");
    if (id && itemId === id) return true;
    if (!host || /(^|\.)awin1\.com$/i.test(host)) return false;
    return advertiserDomains(item).some((domain) => host === domain || host.endsWith("." + domain));
  }) || null;
}
export function extractAwinAdvertiserId(value) {
  try {
    const url = new URL(String(value || ""));
    return url.searchParams.get("awinmid") || "";
  } catch {
    const match = String(value || "").match(/[?&]awinmid=(\d+)/i);
    return match?.[1] || "";
  }
}
export function isAwinTrackingLink(value) {
  const host = hostOf(value);
  return host === "awin1.com" || host.endsWith(".awin1.com")
    || host === "tidd.ly" || host.endsWith(".tidd.ly")
    || Boolean(extractAwinAdvertiserId(value));
}
export async function resolveAwinTrackingUrl(value, fetchImpl = fetch) {
  let current = safePublicHttpsUrl(value);
  if (!current || current.protocol !== "https:") throw new Error("URL Awin deve usar HTTPS e um destino público.");
  let advertiserId = "";
  for (let hop = 0; hop < 9; hop += 1) {
    advertiserId ||= extractAwinAdvertiserId(current.toString());
    const host = current.hostname.toLowerCase();
    if (host === "awin1.com" || host.endsWith(".awin1.com")) {
      const destination = current.searchParams.get("ued");
      if (destination) {
        const decoded = safePublicHttpsUrl(destination);
        if (decoded) return { url: decoded.toString(), advertiserId };
      }
    }
    if (!(host === "awin1.com" || host.endsWith(".awin1.com") || host === "tidd.ly" || host.endsWith(".tidd.ly"))) {
      return { url: current.toString(), advertiserId };
    }
    const response = await fetchImpl(current.toString(), {
      method: "GET", redirect: "manual",
      headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": "Mozilla/5.0 (compatible; DEABOffersBot/1.0)" },
      signal: AbortSignal.timeout(12000)
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("Redirecionamento Awin sem destino.");
      const next = safePublicHttpsUrl(new URL(location, current).toString());
      if (!next || next.protocol !== "https:") throw new Error("Redirecionamento Awin para destino inseguro ou sem HTTPS.");
      advertiserId ||= extractAwinAdvertiserId(next.toString());
      current = next;
      continue;
    }
    if (!response.ok) throw new Error("Redirecionamento Awin respondeu HTTP " + response.status + ".");
    const finalUrl = safePublicHttpsUrl(response.url || current.toString());
    if (!finalUrl || finalUrl.protocol !== "https:") throw new Error("Destino final Awin inválido ou sem HTTPS.");
    return { url: finalUrl.toString(), advertiserId: advertiserId || extractAwinAdvertiserId(finalUrl.toString()) };
  }
  throw new Error("Limite de redirecionamentos Awin excedido.");
}
export function buildAwinLink(destination, advertiser, publisherId = "750521", clickref = "site_ofertas") {
  const url = new URL("https://www.awin1.com/cread.php");
  url.searchParams.set("awinmid", String(advertiser.advertiser_id ?? advertiser.advertiserId ?? advertiser.id));
  url.searchParams.set("awinaffid", String(publisherId));
  url.searchParams.set("clickref", String(clickref));
  url.searchParams.set("ued", String(destination));
  return url.toString();
}
export async function syncAwinAdvertisers(auth, env = {}, fetchImpl = fetch) {
  const token = String(env.AWIN_TOKEN || "").trim();
  if (!token) throw new Error("AWIN_TOKEN não configurado no Cloudflare Pages.");
  if (!auth?.baseUrl || !auth?.serviceKey) throw new Error("Credenciais administrativas do Supabase indisponíveis.");
  const endpoint = "https://api.awin.com/publishers/750521/programmes?relationship=joined";
  const response = await fetchImpl(endpoint, {
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("Awin programmes HTTP " + response.status + ".");
  const payload = await response.json();
  if (!Array.isArray(payload)) throw new Error("A API Awin retornou uma lista de programas inválida.");
  const syncedAt = new Date().toISOString();
  const rows = payload.filter((item) => item?.id && item?.name).map((item) => ({
    advertiser_id: Number(item.id), publisher_id: 750521,
    nome: String(item.name).trim(), display_url: String(item.displayUrl || "").trim(),
    dominios_validos: Array.isArray(item.validDomains)
      ? item.validDomains.map((entry) => String(entry?.domain || "").trim()).filter(Boolean) : [],
    ativo: true, sincronizado_em: syncedAt
  }));
  const headers = {
    apikey: auth.serviceKey, Authorization: "Bearer " + auth.serviceKey,
    Accept: "application/json", "Content-Type": "application/json",
    "Accept-Profile": "afiliados", "Content-Profile": "afiliados"
  };
  const tableUrl = new URL(auth.baseUrl.replace(/\/+$/, "") + "/rest/v1/anunciantes_awin");
  const deactivateUrl = new URL(tableUrl);
  deactivateUrl.searchParams.set("ativo", "eq.true");
  const deactivate = await fetchImpl(deactivateUrl, {
    method: "PATCH", headers: { ...headers, Prefer: "return=minimal" },
    body: JSON.stringify({ ativo: false }), signal: AbortSignal.timeout(10000)
  });
  if (!deactivate.ok) throw new Error("Falha ao desativar relações Awin antigas (" + deactivate.status + ").");
  if (rows.length) {
    const upsertUrl = new URL(tableUrl);
    upsertUrl.searchParams.set("on_conflict", "advertiser_id");
    const saved = await fetchImpl(upsertUrl, {
      method: "POST", headers: { ...headers, Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(rows), signal: AbortSignal.timeout(15000)
    });
    if (!saved.ok) {
      const detail = await saved.text().catch(() => "");
      throw new Error("Falha ao sincronizar anunciantes Awin (" + saved.status + "): " + detail.slice(0, 180));
    }
  }
  return rows.map((row) => ({
    advertiser_id: String(row.advertiser_id), name: row.nome,
    displayUrl: row.display_url, validDomains: row.dominios_validos.map((domain) => ({ domain }))
  }));
}
export async function loadJoinedAwinAdvertisers(auth, fetchImpl = fetch) {
  const endpoint = new URL(auth.baseUrl.replace(/\/+$/, "") + "/rest/v1/anunciantes_awin");
  endpoint.searchParams.set("select", "advertiser_id,nome,display_url,dominios_validos,ativo,sincronizado_em,modo_nicho");
  endpoint.searchParams.set("ativo", "eq.true");
  endpoint.searchParams.set("order", "nome.asc");
  const response = await fetchImpl(endpoint, {
    headers: {
      apikey: auth.serviceKey, Authorization: "Bearer " + auth.serviceKey,
      Accept: "application/json", "Accept-Profile": "afiliados"
    },
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("Falha ao consultar anunciantes Awin aprovados (" + response.status + ").");
  return response.json();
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

export async function convertDraftAffiliateLinks(drafts, env = {}, request, auth) {
  const awinCandidates = (drafts || []).filter((draft) => {
    const url = String(draft.url_afiliado || draft.url_original || "").trim();
    return String(draft.rede || "").toLowerCase() === "awin" || isAwinTrackingLink(url);
  });
  let advertisers = [];
  if (awinCandidates.length) {
    try {
      advertisers = await syncAwinAdvertisers(auth, env);
    } catch (error) {
      console.error("Falha ao validar programas Awin; ofertas Awin serão descartadas:", error?.message || error);
    }
  }
  return Promise.all((drafts || []).map(async (draft) => {
    const original = String(draft.url_afiliado || draft.url_original || "").trim();
    const network = String(draft.rede || "").toLowerCase();
    const isMagalu = isMagaluOffer(original, [draft.titulo, draft.anunciante, draft.texto_bruto].join(" "));
    const normalizedDraft = isMagalu ? { ...draft, anunciante: "Magazine Luiza" } : draft;
    if (!original) return normalizedDraft;
    try {
      if (isMagalu && !isAwinTrackingLink(original)) return normalizedDraft;
      const isAwinCandidate = network === "awin" || isAwinTrackingLink(original);
      if (isAwinCandidate) {
        if (!advertisers.length) {
          console.warn("Oferta Awin descartada: lista joined indisponível ou vazia.", original);
          return null;
        }
        const resolved = isAwinTrackingLink(original)
          ? await resolveAwinTrackingUrl(original) : { url: original, advertiserId: extractAwinAdvertiserId(original) };
        const advertiser = findAwinAdvertiser(resolved.url, advertisers, resolved.advertiserId);
        if (!advertiser) {
          console.warn("Oferta Awin descartada: anunciante não aprovado para o Publisher 750521.", original);
          return null;
        }
        const destination = new URL(resolved.url);
        if (destination.protocol !== "https:") throw new Error("Destino do anunciante Awin precisa usar HTTPS.");
        for (const key of [...destination.searchParams.keys()]) {
          if (/^utm_/i.test(key) || /^(?:awinmid|awinaffid|clickref|clickref2|ued)$/i.test(key)) {
            destination.searchParams.delete(key);
          }
        }
        const finalDestination = destination.toString();
        return {
          ...normalizedDraft, rede: "awin", anunciante: advertiser.name || advertiser.nome,
          url_original: finalDestination,
          url_afiliado: buildAwinLink(finalDestination, advertiser, "750521", "site_ofertas")
        };
      }
      if (isMagaluDomain(original) && !["lomadee", "mercadolivre"].includes(network)) return normalizedDraft;
      if (network === "lomadee") {
        const apiKey = String(env.LOMADEE_API_KEY || "").trim();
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
      if (network === "mercadolivre") {
        if (isOfficialMercadoLivreAffiliate(original)) return normalizedDraft;
        const resolved = await resolveMercadoLivreUrl(original);
        const tagged = tagMercadoLivreUrl(resolved.url);
        return { ...normalizedDraft, url_afiliado: tagged.url, imagem_url: draft.imagem_url || resolved.image || null, badge: "Tag ML aplicada (opcional: substituir por meli.la com ref=)", preco_atual: draft.preco_atual || (resolved.price ? Number(String(resolved.price).replace(",", ".")) : null) };
      }
      return normalizedDraft;
    } catch (error) {
      if (network === "lomadee" || network === "awin" || isAwinTrackingLink(original)) {
        console.warn("Oferta " + (network || "Awin") + " descartada: validação/conversão falhou.", error?.message || error);
        return null;
      }
      return { ...normalizedDraft, link_warning: "Conversão " + draft.rede + " não concluída: " + (error?.message || "erro desconhecido") };
    }
  })).then((rows) => rows.filter(Boolean));
}
