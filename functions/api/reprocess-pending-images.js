import {
  authorizeRequest, json, restHeaders, loadNetworkConfigs, resolveOfferImage,
  isValidStoredImage, fetchChannelPosts, uploadTelegramImage
} from "../_utils/telegram.js";

const FALLBACK_DEAB = "https://ofertasincriveis.deab.com.br/logo.png";
const MAX_BATCH = 4;
const normalize = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function isTelegramPhoto(value) {
  try { return /^cdn\d*\.telesco\.pe$/i.test(new URL(String(value || "")).hostname); } catch { return false; }
}
function isFallbackImage(value) {
  if (isTelegramPhoto(value)) return false;
  return !isValidStoredImage(value) || /(?:ofertasincriveis\.deab\.com\.br\/logo\.png|google\.com\/s2\/favicons|\.ico(?:$|[?#])|favicon|brandmark|placeholder|no[-_]?image|image[-_]?not[-_]?available|(?:^|[\/_-])(?:16|24|32|48|64|96|128)x(?:16|24|32|48|64|96|128)(?:[\/_?.-]|$)|(?:^|[?&])(?:sz|size|width|height|w|h)=(?:[1-9]?[0-9]|1[0-7][0-9])(?:&|$))/i.test(String(value || ""));
}
function getDomain(value) {
  try {
    const raw = String(value || "").trim();
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw);
    return url.protocol === "https:" && url.hostname.includes(".") ? url.hostname.toLowerCase().replace(/^www\./, "") : "";
  } catch { return ""; }
}
async function getRows(auth, table, select, filters, limit = 100) {
  const url = new URL(auth.baseUrl + "/rest/v1/" + table);
  url.searchParams.set("select", select);
  Object.entries(filters).forEach(([key, value]) => url.searchParams.set(key, value));
  url.searchParams.set("limit", String(limit));
  const response = await fetch(url, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Falha ao consultar " + table + " (" + response.status + ").");
  const rows = await response.json();
  return Array.isArray(rows) ? rows : [];
}
async function patchOffer(auth, row, imageUrl) {
  const endpoint = new URL(auth.baseUrl + "/rest/v1/ofertas");
  endpoint.searchParams.set("id", "eq." + row.id);
  endpoint.searchParams.set("imagem_url", row.imagem_url ? "eq." + row.imagem_url : "is.null");
  const response = await fetch(endpoint, {
    method: "PATCH", headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
    body: JSON.stringify({ imagem_url: imageUrl, atualizado_em: new Date().toISOString() }),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("Falha ao atualizar oferta " + row.id + " (" + response.status + ").");
}
async function loadAdvertiserDomains(auth) {
  const domains = new Map();
  try {
    const rows = await getRows(auth, "anunciantes_lomadee", "nome,dominio,ativo", { ativo: "eq.true" }, 5000);
    rows.forEach(row => { const domain = getDomain(row.dominio); if (domain && row.nome) domains.set(normalize(row.nome), domain); });
  } catch { /* usa o logo da rede quando não houver cadastro Lomadee */ }
  try {
    const rows = await getRows(auth, "anunciantes_awin", "nome,display_url,dominios_validos,ativo", { ativo: "eq.true" }, 5000);
    rows.forEach(row => {
      const values = [row.display_url, ...(Array.isArray(row.dominios_validos) ? row.dominios_validos : [])];
      const domain = values.map(getDomain).find(Boolean);
      if (domain && row.nome) domains.set(normalize(row.nome), domain);
    });
  } catch { /* a tabela Awin pode não estar configurada neste ambiente */ }
  return domains;
}
async function telegramPhotoForOffer(auth, row, queueRows) {
  const source = [queueRows.find(item => item.texto_bruto)?.texto_bruto, row.origem_chave].filter(Boolean).join(" ");
  const match = source.match(/(?:\[Fonte:\s*Telegram\s+@|(?:https?:\/\/)?t\.me\/|@)([a-z0-9_]{5,32})\/(\d+)/i);
  if (!match) return "";
  const username = match[1].toLowerCase(), postId = Number(match[2]);
  let imageUrl = "";
  try {
    const posts = await fetchChannelPosts(username, postId + 1);
    imageUrl = posts.find(item => item.id === postId)?.imageUrl || "";
  } catch { /* tenta a URL direta do post */ }
  if (!imageUrl) {
    try {
      const response = await fetch("https://t.me/" + username + "/" + postId + "?embed=1", {
        headers: { Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(8000)
      });
      if (response.ok) {
        const html = await response.text();
        const matchPhoto = html.match(/tgme_widget_message_photo_wrap[\s\S]{0,1800}?background-image\s*:\s*url\((?:&quot;|["']?)(https?:\/\/[^)"']+)(?:&quot;|["']?)\)/i);
        if (matchPhoto?.[1]) imageUrl = matchPhoto[1].replace(/&amp;/g, "&").replace(/\\\//g, "/");
      }
    } catch { /* mensagem indisponível ou removida */ }
  }
  if (!imageUrl) return "";
  return uploadTelegramImage(imageUrl, "restauradas/" + String(row.id) + ".img", auth);
}
export async function onRequestPost(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    const body = await context.request.json().catch(() => ({}));
    const skipped = new Set(Array.isArray(body.skip) ? body.skip.map(String) : []);
    const networks = await loadNetworkConfigs(auth);
    const [queueRows, rows] = await Promise.all([
      getRows(auth, "ofertas_fila", "id,rede,anunciante,titulo,descricao,imagem_url,url_original,url_afiliado,status", {
        status: "eq.pendente", order: "id.asc"
      }, 1000),
      getRows(auth, "ofertas", "id,rede,anunciante,titulo,imagem_url,link_afiliado,origem_chave", {
        ativo: "eq.true", rede: "not.eq.magalu", order: "id.asc"
      }, 1000)
    ]);
    const networkLogos = new Set(networks.map(item => String(item.logo_url || "")).filter(Boolean));
    const pending = queueRows.filter(row => {
      return !skipped.has(String(row.id))
        && (isFallbackImage(row.imagem_url) || networkLogos.has(String(row.imagem_url || "")));
    }).map(row => ({ ...row, _table: "ofertas_fila" }));
    const published = rows.filter(row => {
      return !skipped.has(String(row.id))
        && (isFallbackImage(row.imagem_url) || networkLogos.has(String(row.imagem_url || "")));
    }).map(row => ({ ...row, _table: "ofertas" }));
    const candidates = [...pending, ...published];
    const batch = candidates.slice(0, MAX_BATCH);
    const domains = await loadAdvertiserDomains(auth);
    let updated = 0, failed = 0;
    const falhas = [];
    for (const row of batch) {
      try {
        let imageUrl = "", imageType = "promocao";
        if (row._table === "ofertas_fila") {
          const resolved = await resolvePendingOfferImage({
            row: { ...row, dominio: domains.get(normalize(row.anunciante)) || "" }, networks, env: context.env || {}, targetUrl: row.url_original || row.url_afiliado || ""
          });
          imageUrl = resolved.url;
          imageType = resolved.origem;
        }
        if (row._table === "ofertas" && row.origem_chave) {
          const queueRows = await getRows(auth, "ofertas_fila", "id,texto_bruto,url_original,url_afiliado", { origem_chave: "eq." + row.origem_chave }, 5).catch(() => []);
          try { imageUrl = await telegramPhotoForOffer(auth, row, queueRows); if (imageUrl) imageType = "telegram_post"; }
          catch { /* segue para metadados Open Graph / Twitter */ }
        }
        const config = networks.find(item => item.rede === row.rede);
        if (row._table === "ofertas" && !imageUrl) {
          const sourceRow = row.origem_chave
            ? await getRows(auth, "ofertas_fila", "url_original,url_afiliado", { origem_chave: "eq." + row.origem_chave }, 1).then(items => items[0] || null).catch(() => null)
            : null;
          let targetUrl = String(sourceRow?.url_original || sourceRow?.url_afiliado || row.link_afiliado || "").trim();
          try {
            const tracked = new URL(targetUrl);
            if (/^(?:www\\.)?awin1\\.com$/i.test(tracked.hostname) && tracked.searchParams.get("ued")) {
              targetUrl = tracked.searchParams.get("ued");
            }
          } catch {}
          const pageImage = await resolveOfferImage({ targetUrl, network: row.rede, networks, auth });
          const networkLogo = String(config?.logo_url || "");
          if (pageImage && pageImage !== networkLogo && pageImage !== FALLBACK_DEAB
            && !/google\.com\/s2\/favicons|logo\.clearbit\.com|\.ico(?:$|[?#])/i.test(pageImage)) imageUrl = pageImage;
        }
        if (row._table === "ofertas" && !imageUrl) {
          const configuredLogo = String(config?.logo_url || "");
          const approvedDomains = [
            ["stanley", "stanley1913.com.br"], ["malwee", "malwee.com.br"],
            ["carrefour", "carrefour.com.br"], ["kabum", "kabum.com.br"],
            ["beleza na web", "belezanaweb.com.br"], ["xiaomi", "mibrasil.com.br"],
            ["columbia", "columbiasportswear.com.br"], ["fastshop", "fastshop.com.br"],
            ["consul", "consul.com.br"], ["electrolux", "electrolux.com.br"],
            ["samsung", "samsung.com"], ["motorola", "motorola.com.br"],
            ["magalu", "magazineluiza.com.br"], ["magazine luiza", "magazineluiza.com.br"],
            ["mercado livre", "mercadolivre.com.br"], ["shopee", "shopee.com.br"],
            ["amazon", "amazon.com.br"], ["apple", "apple.com"],
            ["sony", "sony.com.br"], ["philips", "philips.com"], ["jbl", "jbl.com"]
          ];
          const advertiser = normalize(row.anunciante);
          const approvedDomain = approvedDomains.find(([name]) => advertiser.includes(name))?.[1] || "";
          const domain = domains.get(advertiser) || approvedDomain;
          if (configuredLogo && isValidStoredImage(configuredLogo)
            && !/\.ico(?:$|[?#])|google\.com\/s2\/favicons|favicon/i.test(configuredLogo)) {
            imageUrl = configuredLogo;
            imageType = "logo_rede";
          } else if (domain) {
            imageUrl = "https://logo.clearbit.com/" + domain + "?size=512";
            imageType = "logo_anunciante";
          } else {
            imageUrl = FALLBACK_DEAB;
            imageType = "logo_deab";
          }
        }
        if (!imageUrl || !isValidStoredImage(imageUrl)) throw new Error("Não foi possível obter imagem ou logo válido.");
        if (row._table === "ofertas_fila") {
          const endpoint = new URL(auth.baseUrl + "/rest/v1/ofertas_fila");
          endpoint.searchParams.set("id", "eq." + row.id);
          endpoint.searchParams.set("imagem_url", row.imagem_url ? "eq." + row.imagem_url : "is.null");
          const response = await fetch(endpoint, {
            method: "PATCH", headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
            body: JSON.stringify({ imagem_url: imageUrl, imagem_origem: imageType }),
            signal: AbortSignal.timeout(10000)
          });
          if (!response.ok) throw new Error("Falha ao atualizar fila " + row.id + " (" + response.status + ").");
        } else await patchOffer(auth, row, imageUrl);
        const curated = row._table === "ofertas" ? await getRows(auth, "ofertas_curadas", "id,imagem_url", row.origem_chave
          ? { origem_chave: "eq." + row.origem_chave } : { url_destino: "eq." + row.link_afiliado }, 5).catch(() => []) : [];
        for (const item of curated) {
          if (!isFallbackImage(item.imagem_url)) continue;
          const update = new URL(auth.baseUrl + "/rest/v1/ofertas_curadas");
          update.searchParams.set("id", "eq." + item.id);
          update.searchParams.set("imagem_url", item.imagem_url ? "eq." + item.imagem_url : "is.null");
          const response = await fetch(update, {
            method: "PATCH", headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
            body: JSON.stringify({ imagem_url: imageUrl, imagem_tipo: imageType }),
            signal: AbortSignal.timeout(10000)
          });
          if (!response.ok) throw new Error("Falha ao sincronizar imagem na curadoria (" + response.status + ").");
        }
        updated++;
      } catch (error) {
        failed++;
        falhas.push({ id: row.id, titulo: row.titulo, error: error?.message || "Falha ao restaurar imagem." });
      }
    }
    return json({ ok: true, updated, failed, remaining: Math.max(0, candidates.length - batch.length), done: candidates.length <= batch.length, falhas });
  } catch (error) {
    const message = error?.message || "Falha ao restaurar imagens pendentes.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500;
    return json({ ok: false, error: message }, status);
  }
}
