import {
  authorizeRequest, json, restHeaders, loadNetworkConfigs, saveOfferDrafts
} from "../_utils/telegram.js";
import { createLomadeeShortLink, LOMADEE_CHANNELS } from "../_utils/affiliate-links.js";
import { resolveLomadeeImage } from "../_utils/offer-images.js";

const API = "https://api.lomadee.com.br";
const PAGE_LIMIT = 20;
const MAX_CAMPAIGN_PAGES = 200;
const IDENTITY_BATCH_SIZE = 500;
const EXTERNAL_TIMEOUT_MS = 4000;

async function loadActiveAdvertisers(auth) {
  const url = new URL(auth.baseUrl + "/rest/v1/anunciantes_lomadee");
  url.searchParams.set("select", "organization_id,nome,dominio,ativo,modo_nicho");
  url.searchParams.set("ativo", "eq.true");
  url.searchParams.set("order", "nome.asc");
  const response = await fetch(url, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(EXTERNAL_TIMEOUT_MS) });
  if (!response.ok) throw new Error("Falha ao consultar anunciantes ativos Lomadee (" + response.status + ").");
  const rows = await response.json();
  const unique = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const id = String(row.organization_id || "").trim();
    if (id && row.ativo === true) unique.set(id, row);
  }
  return [...unique.values()];
}
async function loadGlobalNicheFilter(auth) {
  try {
    const url = new URL(auth.baseUrl + "/rest/v1/config_filtro_telegram");
    url.searchParams.set("select", "ativo,palavras_permitidas,palavras_bloqueadas");
    url.searchParams.set("id", "eq.1");
    const response = await fetch(url, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(EXTERNAL_TIMEOUT_MS) });
    if (!response.ok) return { ativo: false };
    const rows = await response.json();
    return rows[0] || { ativo: false };
  } catch { return { ativo: false }; }
}
function normalizeNiche(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function campaignTitle(campaign) {
  return String(campaign.name ?? campaign.title ?? campaign.campaignName ?? campaign.description ?? "Campanha Lomadee")
    .replace(/\s+/g, " ").trim().slice(0, 240);
}
function campaignPassesNiche(campaign, advertiser, config) {
  if (advertiser?.modo_nicho === "importar_tudo" || config?.ativo !== true) return true;
  const text = normalizeNiche([campaignTitle(campaign), campaign.description, campaign.details, advertiser.nome,
    campaign.code, campaign.couponCode].filter(Boolean).join(" "));
  const blocked = Array.isArray(config.palavras_bloqueadas) ? config.palavras_bloqueadas : [];
  if (blocked.some(word => normalizeNiche(word) && text.includes(normalizeNiche(word)))) return false;
  const allowed = Array.isArray(config.palavras_permitidas) ? config.palavras_permitidas.filter(Boolean) : [];
  return !allowed.length || allowed.some(word => text.includes(normalizeNiche(word)));
}
function normalizeCampaignRows(payload) {
  const data = payload?.data;
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.campaigns)) return data.campaigns;
  if (data && typeof data === "object" && (data.id || data.campaignId || data.name || data.title)) return [data];
  if (Array.isArray(payload?.campaigns)) return payload.campaigns;
  return [];
}
async function loadCampaigns(apiKey, advertisers) {
  const all = [];
  const ids = advertisers.map(row => String(row.organization_id));
  for (let offset = 0; offset < ids.length; offset += 20) {
    const organizationIds = ids.slice(offset, offset + 20);
    for (let page = 1; page <= MAX_CAMPAIGN_PAGES; page++) {
      const url = new URL(API + "/affiliate/campaigns");
      url.searchParams.set("page", String(page));
      url.searchParams.set("limit", String(PAGE_LIMIT));
      url.searchParams.set("types", "Offer,PersonalCoupon,GenericCoupon");
      url.searchParams.set("status", "onTime");
      for (const organizationId of organizationIds) url.searchParams.append("organizationIds", organizationId);
      const response = await fetch(url, {
        headers: { "x-api-key": apiKey, Accept: "application/json" },
        signal: AbortSignal.timeout(EXTERNAL_TIMEOUT_MS)
      });
      if (!response.ok) {
        const detail = (await response.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 180);
        throw new Error("Lomadee campaigns HTTP " + response.status + (detail ? ": " + detail : "."));
      }
      const payload = await response.json();
      const rows = normalizeCampaignRows(payload);
      all.push(...rows);
      const totalPages = Number(payload.meta?.totalPages || payload.pagination?.totalPages || 0);
      if (!rows.length || (totalPages && page >= totalPages) || (!totalPages && rows.length < PAGE_LIMIT)) break;
    }
  }
  const unique = new Map();
  for (const row of all) {
    const key = String(row.id ?? row.campaignId ?? JSON.stringify(row).slice(0, 180));
    unique.set(key, row);
  }
  return [...unique.values()];
}
function campaignOrganizationId(row) {
  return String(row.organizationId ?? row.organization_id ?? row.brandId ?? row.brand_id
    ?? row.organization?.id ?? row.brand?.id ?? row.advertiser?.id ?? "").trim();
}
function campaignTarget(row) {
  return String(row.url ?? row.targetUrl ?? row.destinationUrl ?? row.landingPage
    ?? row.campaignUrl ?? row.link ?? row.destination_url ?? "").trim();
}
function isCouponCampaign(campaign) {
  return ["PersonalCoupon", "GenericCoupon", "Coupon"].includes(String(campaign.type || campaign.campaignType || ""));
}
function shortUrlFromChannel(channels, channelId) {
  if (!Array.isArray(channels)) return "";
  const selected = channels.find(item => String(item.id) === String(channelId))
    || channels.find(item => /DEAB.*Ofertas.*Site/i.test(String(item.name || "")));
  const urls = Array.isArray(selected?.shortUrls) ? selected.shortUrls : [];
  for (const item of urls) {
    const value = typeof item === "string" ? item : String(item?.url || item?.shortUrl || "");
    if (/^https:\/\/(?:[a-z0-9-]+\.)?lmdee\.link\//i.test(value)) return value;
  }
  return "";
}
async function createCampaignFeatureLink({ campaign, organizationId, apiKey, channelId }) {
  const type = isCouponCampaign(campaign) ? "Coupon" : "Offer";
  const featureId = String(campaign.id || campaign.campaignId || "");
  if (!featureId) throw new Error("Campanha Lomadee sem identificador para gerar link afiliado.");
  const response = await fetch(API + "/affiliate/shortener/url", {
    method: "POST",
    headers: { "x-api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ organizationId, type, featureId }),
    signal: AbortSignal.timeout(EXTERNAL_TIMEOUT_MS)
  });
  if (!response.ok) throw new Error("Lomadee shortener HTTP " + response.status + ".");
  const shortUrl = shortUrlFromChannel(await response.json(), channelId);
  if (!shortUrl) throw new Error("A Lomadee não retornou link para o canal " + channelId + ".");
  return shortUrl;
}
async function createCustomShortLink({ url, organizationId, channelId, apiKey }) {
  const response = await fetch(API + "/affiliate/shortener/url", { method: "POST",
    headers: { "x-api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ organizationId, type: "Custom", url }), signal: AbortSignal.timeout(EXTERNAL_TIMEOUT_MS) });
  if (!response.ok) throw new Error("Lomadee shortener HTTP " + response.status + ".");
  return shortUrlFromChannel(await response.json(), channelId);
}
async function createCampaignAffiliateLink({ campaign, advertiser, apiKey, channelId }) {
  const target = campaignTarget(campaign);
  const isSpreadsheet = String(campaign.offerType || "").toLowerCase() === "spreadsheet";
  if (target && !isSpreadsheet && !isCouponCampaign(campaign)) {
    const value = await createCustomShortLink({ url: target, organizationId: advertiser.organization_id, channelId, apiKey });
    if (value) return { url: value, destination: target };
  }
  const url = await createCampaignFeatureLink({
    campaign, organizationId: advertiser.organization_id, apiKey, channelId
  });
  return { url, destination: target || url };
}
function parsePrice(value) {
  const raw = String(value ?? "").replace(/[^\d.,]/g, "");
  if (!raw) return 0;
  const normalized = raw.includes(",") && raw.lastIndexOf(",") > raw.lastIndexOf(".")
    ? raw.replace(/\./g, "").replace(",", ".") : raw.replace(/,/g, "");
  const result = Number(normalized);
  return Number.isFinite(result) && result > 0 ? result : 0;
}
async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value || "")));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
function hashSourceForDraft(draft) {
  return draft.hash_dedup || [draft.rede || "lomadee", draft.codigo_externo, draft.titulo, draft.cupom,
    draft.url_afiliado || draft.url_original || ""].join("|");
}
async function loadExistingIdentities(auth, drafts) {
  const byOrigin = new Map(), byHash = new Map(), byPublishedOrigin = new Set();
  const identities = await Promise.all(drafts.map(async draft => { const hash = await sha256(hashSourceForDraft(draft)); return { hash, origin: "lomadee:hash:" + hash }; }));
  if (!identities.length) return { byOrigin, byHash, byPublishedOrigin, identities };
  const hashes = [...new Set(identities.map(item => item.hash))], origins = [...new Set(identities.map(item => item.origin))];
  const queueUrl = new URL(auth.baseUrl + "/rest/v1/ofertas_fila");
  queueUrl.searchParams.set("select", "id,status,origem_chave,hash_dedup,expira_em");
  queueUrl.searchParams.set("or", "(hash_dedup.in.(" + hashes.join(",") + "),origem_chave.in.(" + origins.join(",") + "))");
  queueUrl.searchParams.set("limit", "10000");
  const queueResponse = await fetch(queueUrl, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(EXTERNAL_TIMEOUT_MS) });
  if (!queueResponse.ok) throw new Error("Falha ao verificar duplicidades na fila Lomadee (" + queueResponse.status + ").");
  for (const row of await queueResponse.json()) { if (row.hash_dedup) byHash.set(row.hash_dedup, row); if (row.origem_chave) byOrigin.set(row.origem_chave, row); }
  const publishedUrl = new URL(auth.baseUrl + "/rest/v1/ofertas");
  publishedUrl.searchParams.set("select", "id,origem_chave"); publishedUrl.searchParams.set("ativo", "eq.true");
  publishedUrl.searchParams.set("origem_chave", "in.(" + origins.join(",") + ")"); publishedUrl.searchParams.set("limit", "10000");
  const publishedResponse = await fetch(publishedUrl, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(EXTERNAL_TIMEOUT_MS) });
  if (!publishedResponse.ok) throw new Error("Falha ao verificar ofertas Lomadee já publicadas (" + publishedResponse.status + ").");
  for (const row of await publishedResponse.json()) if (row.origem_chave) byPublishedOrigin.add(row.origem_chave);
  return { byOrigin, byHash, byPublishedOrigin, identities };
}

export const __test = { normalizeCampaignRows, isCouponCampaign, shortUrlFromChannel, hashSourceForDraft };

export async function onRequest(context) {
  if (String(context?.request?.method || "GET").toUpperCase() !== "POST") {
    return json({ ok: false, error: "Método não permitido. Use POST." }, 405);
  }
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    const apiKey = String(context.env?.LOMADEE_APP_TOKEN || context.env?.LOMADEE_TOKEN || context.env?.LOMADEE_API_KEY || "").trim();
    if (!apiKey) {
      return json({
        ok: false,
        error: "LOMADEE_APP_TOKEN (ou LOMADEE_TOKEN/LOMADEE_API_KEY) não configurada no Cloudflare Pages. Cadastre a chave de API da Lomadee nas variáveis de ambiente."
      }, 503);
    }
    const channelId = String(context.env?.LOMADEE_SOURCE_ID || context.env?.LOMADEE_CHANNEL_ID || LOMADEE_CHANNELS.site || "").trim();
    if (!channelId) {
      return json({ ok: false, error: "LOMADEE_SOURCE_ID não configurado e nenhum canal padrão Lomadee disponível em config/lomadee-channels.json." }, 503);
    }

    const allAdvertisers = await loadActiveAdvertisers(auth);
    const requestUrl = new URL(context.request.url);
    const offset = Math.max(0, Number.parseInt(requestUrl.searchParams.get("offset") || "0", 10) || 0);
    const limit = Math.min(4, Math.max(1, Number.parseInt(requestUrl.searchParams.get("limit") || "4", 10) || 4));
    const advertisers = allAdvertisers.slice(offset, offset + limit);
    if (!advertisers.length) {
      return json({
        ok: true, advertisers: 0, advertisersConsulted: 0, totalAdvertisers: allAdvertisers.length, offset, limit, total: 0, found: 0, imported: 0, skipped: 0,
        message: "Lomadee: nenhum anunciante ativo habilitado. Ative ao menos uma loja em Redes & Anunciantes."
      });
    }

    if (!advertisers.length) return json({ ok: true, advertisers: 0, advertisersConsulted: 0, totalAdvertisers: allAdvertisers.length, offset, limit, total: 0, found: 0, imported: 0, skipped: 0, message: "Todos os anunciantes ativos já foram consultados." });
    const byId = new Map(advertisers.map(row => [String(row.organization_id), row]));
    const [campaigns, networks, nicheFilter] = await Promise.all([
      loadCampaigns(apiKey, advertisers),
      loadNetworkConfigs(auth),
      loadGlobalNicheFilter(auth)
    ]);
    const drafts = [];
    let skipped = 0;
    let matched = 0;

    for (const campaign of campaigns) {
      const advertiser = byId.get(campaignOrganizationId(campaign));
      if (!advertiser) { skipped++; continue; }
      matched++;
      if (!campaignPassesNiche(campaign, advertiser, nicheFilter)) { skipped++; continue; }
      const periodEnd = campaign.period?.endAt || campaign.endDate || campaign.end_date || campaign.validUntil || "";
      if (periodEnd && Number.isFinite(Date.parse(periodEnd)) && Date.parse(periodEnd) < Date.now()) { skipped++; continue; }

      try {
        const affiliate = await createCampaignAffiliateLink({ campaign, advertiser, apiKey, channelId });
        const coupon = String(campaign.code ?? campaign.couponCode ?? campaign.coupon_code ?? campaign.coupon?.code ?? "").trim();
        const currentPrice = parsePrice(campaign.price ?? campaign.currentPrice ?? campaign.current_price);
        const originalPrice = parsePrice(campaign.originalPrice ?? campaign.original_price);
        const resolvedImage = await resolveLomadeeImage({
          campaign, advertiser, networks, env: context.env || {}, targetUrl: affiliate.destination || campaignTarget(campaign)
        });
        const campaignId = String(campaign.id ?? campaign.campaignId ?? affiliate.destination);
        drafts.push({
          rede: "lomadee", tipo: "promocao", origem: "lomadee_campaign",
          anunciante: advertiser.nome,
          titulo: campaignTitle(campaign),
          descricao: String(campaign.description ?? campaign.details ?? "").slice(0, 1500),
          cupom: coupon || null,
          preco_atual: currentPrice || 0,
          preco_original: originalPrice || null,
          imagem_url: resolvedImage.url,
          imagem_origem: resolvedImage.origem,
          url_original: affiliate.destination,
          url_afiliado: affiliate.url,
          validade_ate: String(periodEnd).slice(0, 10) || null,
          hash_dedup: ["lomadee_campaign", advertiser.organization_id, campaign.type || "", campaignId].join("|")
        });
      } catch (error) {
        skipped++;
        console.warn("Campanha Lomadee ignorada por falha no link:", error?.message || error);
      }
    }

    if (!drafts.length) {
      const message = "Lomadee: " + advertisers.length + " anunciantes consultados, " + matched
        + " campanhas/cupons vigentes encontrados, 0 novos adicionados na Fila de Aprovação. "
        + (matched ? "Nenhum item passou pelos filtros ou a Lomadee não forneceu links válidos para o canal configurado." : "A API não retornou campanhas ou cupons vigentes para os anunciantes ativos.");
      return json({ ok: true, advertisers: advertisers.length, advertisersConsulted: advertisers.length, totalAdvertisers: allAdvertisers.length, offset, limit, total: campaigns.length, found: matched, imported: 0, skipped, message });
    }

    const identities = await loadExistingIdentities(auth, drafts);
    const newCount = drafts.filter((draft, index) => {
      const identity = identities.identities[index];
      return !identities.byHash.has(identity.hash)
        && !identities.byOrigin.has(identity.origin)
        && !identities.byPublishedOrigin.has(identity.origin);
    }).length;
    const existingCount = drafts.length - newCount;

    await saveOfferDrafts(drafts, {
      auth, networks, sourceLabel: "Campanhas e cupons oficiais Lomadee",
      recentIdentities: {
        byOrigin: identities.byOrigin,
        byHash: identities.byHash,
        byPublishedOrigin: identities.byPublishedOrigin
      }
    });

    const message = "Lomadee: " + advertisers.length + " anunciantes consultados, " + matched
      + " campanhas/cupons vigentes encontrados, " + newCount + " novos adicionados na Fila de Aprovação"
      + (existingCount ? " (" + existingCount + " já existentes)." : ".");
    return json({
      ok: true,
      advertisers: advertisers.length,
      advertisersConsulted: advertisers.length,
      totalAdvertisers: allAdvertisers.length,
      offset,
      limit,
      total: campaigns.length,
      found: matched,
      imported: newCount,
      existing: existingCount,
      skipped,
      message
    });
  } catch (error) {
    const message = error?.message || "Falha ao importar campanhas Lomadee.";
    return json({ ok: false, error: message }, /autentica|sessão|acesso restrito/i.test(message) ? 401 : 502);
  }
}
