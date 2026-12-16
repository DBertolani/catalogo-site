import {
  authorizeRequest, json, restHeaders, loadNetworkConfigs, saveOfferDrafts
} from "../_utils/telegram.js";
import { createLomadeeShortLink, LOMADEE_CHANNELS } from "../_utils/affiliate-links.js";

const API = "https://api.lomadee.com.br";
function domainOf(value) {
  try { return new URL(/^https?:\/\//i.test(String(value || "")) ? value : "https://" + value).hostname.toLowerCase().replace(/^www\./, ""); }
  catch { return ""; }
}
function parsePrice(value) {
  const raw = String(value ?? "").replace(/[^\d.,]/g, "");
  if (!raw) return 0;
  const normalized = raw.includes(",") && raw.lastIndexOf(",") > raw.lastIndexOf(".")
    ? raw.replace(/\./g, "").replace(",", ".") : raw.replace(/,/g, "");
  const result = Number(normalized);
  return Number.isFinite(result) && result > 0 ? result : 0;
}
async function loadActiveAdvertisers(auth) {
  const url = new URL(auth.baseUrl + "/rest/v1/anunciantes_lomadee");
  url.searchParams.set("select", "organization_id,nome,dominio,ativo,modo_nicho");
  url.searchParams.set("ativo", "eq.true");
  const response = await fetch(url, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("Falha ao consultar anunciantes ativos Lomadee (" + response.status + ").");
  return response.json();
}
async function loadGlobalNicheFilter(auth) {
  try {
    const url = new URL(auth.baseUrl + "/rest/v1/config_filtro_telegram");
    url.searchParams.set("select", "ativo,palavras_permitidas,palavras_bloqueadas");
    url.searchParams.set("id", "eq.1");
    const response = await fetch(url, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(8000) });
    if (!response.ok) return { ativo: false };
    const rows = await response.json();
    return rows[0] || { ativo: false };
  } catch { return { ativo: false }; }
}
function normalizeNiche(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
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

async function loadCampaigns(apiKey) {
  const all = [];
  for (const types of ["Offer", "PersonalCoupon,GenericCoupon"]) {
    for (let page = 1; page <= 200; page++) {
      const url = new URL(API + "/affiliate/campaigns");
      url.searchParams.set("page", String(page));
      url.searchParams.set("limit", "20");
      url.searchParams.set("types", types);
      url.searchParams.set("status", "onTime");
      const response = await fetch(url, {
        headers: { "x-api-key": apiKey, Accept: "application/json" },
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw new Error("Lomadee campaigns (" + types + ") HTTP " + response.status + ".");
      const payload = await response.json();
      const rows = Array.isArray(payload.data) ? payload.data : [];
      all.push(...rows);
      const totalPages = Number(payload.meta?.totalPages || payload.pagination?.totalPages || 0);
      if ((totalPages && page >= totalPages) || (!totalPages && rows.length < 20) || !rows.length) break;
    }
  }
  const unique = new Map();
  for (const row of all) unique.set(String(row.id ?? row.campaignId ?? JSON.stringify(row).slice(0, 160)), row);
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
function campaignTitle(row) {
  return String(row.name ?? row.title ?? row.campaignName ?? row.description ?? "Campanha Lomadee").replace(/\s+/g, " ").trim().slice(0, 240);
}
export async function onRequest(context) {
  if (String(context?.request?.method || "GET").toUpperCase() !== "POST") {
    return json({ ok: false, error: "Método não permitido. Use POST." }, 405);
  }
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    const apiKey = String(context.env?.LOMADEE_TOKEN || context.env?.LOMADEE_API_KEY || "").trim();
    if (!apiKey) return json({ ok: false, error: "LOMADEE_TOKEN/LOMADEE_API_KEY não configurada no Cloudflare Pages." }, 503);
    const advertisers = await loadActiveAdvertisers(auth);
    if (!advertisers.length) return json({ ok: true, total: 0, imported: 0, skipped: 0, message: "Nenhum anunciante ativo selecionado." });
    const byId = new Map(advertisers.map(row => [String(row.organization_id), row]));
    const campaigns = await loadCampaigns(apiKey);
    const [networks, nicheFilter] = await Promise.all([loadNetworkConfigs(auth), loadGlobalNicheFilter(auth)]);
    const drafts = [];
    let skipped = 0;
    for (const campaign of campaigns) {
      const organizationId = campaignOrganizationId(campaign);
      let advertiser = byId.get(organizationId);
      if (!advertiser) {
        const campaignDomain = domainOf(campaign.website || campaign.site || campaign.brand?.site || campaign.brand?.url || "");
        advertiser = advertisers.find(row => {
          const approvedDomain = domainOf(row.dominio);
          return approvedDomain && campaignDomain && (campaignDomain === approvedDomain || campaignDomain.endsWith("." + approvedDomain));
        });
      }
      if (!advertiser || !campaignPassesNiche(campaign, advertiser, nicheFilter)) { skipped++; continue; }
      const destination = campaignTarget(campaign);
      if (!destination) { skipped++; continue; }
      let parsed;
      try { parsed = new URL(destination); } catch { skipped++; continue; }
      if (parsed.protocol !== "https:" || !parsed.hostname || /^(?:localhost|127\.|10\.|192\.168\.)/i.test(parsed.hostname)) { skipped++; continue; }
      try {
        let affiliateUrl = destination;
        if (!/^(?:[a-z0-9-]+\.)?lmdee\.link$/i.test(parsed.hostname)) {
          const short = await createLomadeeShortLink({
            url: destination, organizationId: advertiser.organization_id,
            channelId: LOMADEE_CHANNELS.site, apiKey
          });
          affiliateUrl = typeof short.url === "string" ? short.url : String(short.url?.url || short.url?.shortUrl || "");
        }
        if (!/^https:\/\/(?:[a-z0-9-]+\.)?lmdee\.link\//i.test(affiliateUrl)) { skipped++; continue; }
        const imageValue = campaign.imageUrl ?? campaign.image_url ?? campaign.image ?? campaign.bannerUrl ?? campaign.logoUrl ?? "";
        const image = typeof imageValue === "string" ? imageValue : (imageValue?.url || imageValue?.src || "");
        const coupon = String(campaign.code ?? campaign.couponCode ?? campaign.coupon_code ?? campaign.coupon?.code ?? "").trim();
        const currentPrice = parsePrice(campaign.price ?? campaign.currentPrice ?? campaign.current_price);
        const originalPrice = parsePrice(campaign.originalPrice ?? campaign.original_price);
        drafts.push({
          rede: "lomadee", tipo: "promocao", origem: "lomadee_campaign",
          anunciante: advertiser.nome, titulo: campaignTitle(campaign),
          descricao: String(campaign.description ?? campaign.details ?? "").slice(0, 1500),
          cupom: coupon || null, preco_atual: currentPrice || 0, preco_original: originalPrice || null,
          imagem_url: /^https:\/\//i.test(image) ? image : null,
          url_original: destination, url_afiliado: affiliateUrl,
          validade_ate: String(campaign.endDate ?? campaign.end_date ?? campaign.validUntil ?? "").slice(0, 10) || null,
          hash_dedup: ["lomadee_campaign", advertiser.organization_id, campaign.id || campaign.campaignId || destination].join("|")
        });
      } catch { skipped++; }
    }
    const saved = await saveOfferDrafts(drafts, {
      auth, networks, sourceLabel: "Campanhas e cupons oficiais Lomadee"
    });
    return json({
      ok: true, total: campaigns.length, imported: saved.length,
      skipped: skipped + Math.max(0, drafts.length - saved.length),
      advertisers: advertisers.length, message: saved.length + " campanha(s)/cupom(ns) enviados à fila de aprovação."
    });
  } catch (error) {
    const message = error?.message || "Falha ao importar campanhas Lomadee.";
    return json({ ok: false, error: message }, /autentica|sessão|acesso restrito/i.test(message) ? 401 : 502);
  }
}
