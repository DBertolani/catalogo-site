import { parseTelegramMessages } from "../../admin/telegram-parser.mjs";
import { inferirMarca } from "../../shared/brand-utils.mjs";
import { convertDraftAffiliateLinks } from "../_utils/affiliate-links.js";
import {
  authorizeRequest, json, restHeaders, loadNetworkConfigs, fetchChannelPosts,
  saveOfferDrafts, updateChannelCursor, loadRecentTelegramIdentities, syncPublishedOffer
} from "../_utils/telegram.js";
import { autoPublishTelegramEnabled, autoPublicarRascunhosTelegramSeguro } from "../_utils/auto-publish.js";

const MAX_CHANNELS_PER_RUN = 100;
const MAX_POSTS_PER_RUN = 3;
const MAX_REIMPORT_POSTS_PER_RUN = 15;
const MAX_PAGES_PER_CHANNEL = 3;
const DEFAULT_NICHE_ALLOWED = ["smartphone","celular","xiaomi","poco","redmi","samsung","galaxy","motorola","iphone","notebook","tablet","tv","smart tv","monitor","fone","smartwatch","air fryer","geladeira","ar condicionado","lavadora","eletrodomestico"];

const NETWORK_HEADER = {
  awin: "[Awin] Lista de ofertas",
  magalu: "[Magalu]",
  lomadee: "[Lomadee]",
  shopee: "[Shopee]",
  mercadolivre: "[Mercado Livre]",
  amazon: "[Amazon]",
  outros: ""
};

async function loadTelegramNicheFilter(auth) {
  const url = new URL(auth.baseUrl + "/rest/v1/config_filtro_telegram");
  url.searchParams.set("select", "ativo,palavras_permitidas,palavras_bloqueadas");
  url.searchParams.set("id", "eq.1");
  const response = await fetch(url, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("Falha ao consultar filtro de nicho Telegram (" + response.status + ").");
  const rows = await response.json();
  return rows[0] || { ativo: true, palavras_permitidas: DEFAULT_NICHE_ALLOWED, palavras_bloqueadas: [] };
}
function normalizarNicho(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
export function postPermitidoPeloNicho(texto, config = {}, advertiserModes = []) {
  const content = " " + normalizarNicho(texto) + " ";
  const allFromStore = (Array.isArray(advertiserModes) ? advertiserModes : []).some(row => {
    if (row?.modo_nicho !== "importar_tudo" || row?.ativo === false) return false;
    const name = normalizarNicho(row.nome).replace(/\b(?:br|brasil|loja|store)\b/g, " ").replace(/\s+/g, " ").trim();
    const domain = normalizarNicho(String(row.dominio || "").replace(/^www\./i, "").split(".")[0]);
    const aliases = { mibrasil: "xiaomi", "stanley1913": "stanley", "stanley-pmi": "stanley", fastshop: "fastshop", kabum: "kabum", columbia: "columbia", malwee: "malwee" };
    const alias = aliases[domain] || "";
    return (name && content.includes(" " + name + " "))
      || (domain && domain.length > 2 && content.includes(" " + domain + " "))
      || (alias && content.includes(" " + alias + " "));
  });
  if (allFromStore || config.ativo !== true) return true;
  const blocked = Array.isArray(config.palavras_bloqueadas) ? config.palavras_bloqueadas : [];
  if (blocked.some(word => word && content.includes(" " + normalizarNicho(word) + " "))) return false;
  const allowed = Array.isArray(config.palavras_permitidas) ? config.palavras_permitidas.filter(Boolean) : [];
  return !allowed.length || allowed.some(word => content.includes(" " + normalizarNicho(word) + " "));
}

async function loadAdvertiserNicheModes(auth) {
  const tables = [
    ["anunciantes_awin", "nome,modo_nicho,ativo"],
    ["anunciantes_lomadee", "nome,dominio,modo_nicho,ativo"]
  ];
  const results = await Promise.all(tables.map(async ([table, select]) => {
    const url = new URL(auth.baseUrl + "/rest/v1/" + table);
    url.searchParams.set("select", select);
    url.searchParams.set("ativo", "eq.true");
    url.searchParams.set("modo_nicho", "eq.importar_tudo");
    url.searchParams.set("limit", "2000");
    const response = await fetch(url, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(8000) });
    if (!response.ok) return [];
    const rows = await response.json();
    return Array.isArray(rows) ? rows : [];
  }));
  return results.flat();
}
function dataLocalSaoPaulo(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function dataPostagemSaoPaulo(datetime) {
  if (!datetime) return "";
  const date = new Date(datetime);
  return Number.isNaN(date.getTime()) ? "" : dataLocalSaoPaulo(date);
}

async function fetchNewPosts(username, lastPostId, today) {
  const collected = new Map();
  let beforeId = null;
  let reachedBoundary = false;
  let previousOldest = Number.POSITIVE_INFINITY;

  for (let pageNumber = 0; pageNumber < MAX_PAGES_PER_CHANNEL; pageNumber++) {
    const page = await fetchChannelPosts(username, beforeId);
    if (!page.length) {
      reachedBoundary = true;
      break;
    }

    let foundOlderDate = false;
    for (const post of page) {
      const postDate = dataPostagemSaoPaulo(post.datetime);
      if (postDate === today && post.id > lastPostId) collected.set(post.id, post);
      else if (postDate && postDate < today) foundOlderDate = true;
    }

    if (foundOlderDate) {
      reachedBoundary = true;
      break;
    }

    const oldestId = page[0].id;
    if (oldestId <= lastPostId || page.length < 20) {
      reachedBoundary = true;
      break;
    }
    if (oldestId >= previousOldest) throw new Error("A paginação do Telegram não avançou para postagens anteriores.");
    previousOldest = oldestId;
    beforeId = oldestId;
  }

  if (!reachedBoundary && collected.size) {
    throw new Error("Há mais de " + (MAX_PAGES_PER_CHANNEL * 20) + " postagens de hoje no canal. O cursor foi preservado para evitar perda de mensagens.");
  }
  return [...collected.values()].sort((a, b) => a.id - b.id);
}

export function selecionarCanaisTelegram(channels, requestedUsername = "", includeAllWhenEmpty = false) {
  const list = Array.isArray(channels) ? channels : [];
  const target = String(requestedUsername || "").replace(/^@/, "").trim().toLowerCase();
  if (!target) return includeAllWhenEmpty ? list : list.slice(0, 1);
  return list.filter((channel) => String(channel.username || "").replace(/^@/, "").trim().toLowerCase() === target);
}

async function loadActiveChannels(auth) {
  const endpoint = new URL(auth.baseUrl + "/rest/v1/canais_telegram");
  endpoint.searchParams.set("select", "id,nome,username,rede_padrao,ultimo_post_id,ativo");
  endpoint.searchParams.set("ativo", "eq.true");
  endpoint.searchParams.set("order", "atualizado_em.asc,username.asc");
  endpoint.searchParams.set("limit", String(MAX_CHANNELS_PER_RUN));
  const response = await fetch(endpoint, {
    headers: restHeaders(auth, "afiliados"),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("Falha ao consultar canais_telegram (" + response.status + ").");
  return response.json();
}

export async function onRequestPost(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {}, { allowCron: true });
    const requestUrl = new URL(context.request.url);
    const requestedUsername = requestUrl.searchParams.get("username") || "";
    const reimport = requestUrl.searchParams.get("reimport") === "true";
    const [allChannels, networks, nicheFilter, advertiserModes] = await Promise.all([loadActiveChannels(auth), loadNetworkConfigs(auth), loadTelegramNicheFilter(auth), loadAdvertiserNicheModes(auth)]);
    const channels = selecionarCanaisTelegram(allChannels, requestedUsername, reimport);
    const today = dataLocalSaoPaulo(new Date());
    const results = [];
    let postsProcessed = 0;
    let draftsProcessed = 0;
    let postsFiltered = 0;
    // O modo automático exige o valor literal "true" ou "1"; por padrão, a fila continua manual.
    const autoPublishEnabled = autoPublishTelegramEnabled(context.env?.AUTO_PUBLISH_TELEGRAM);
    const draftIdentities = [];
    let remainingPosts = reimport ? MAX_REIMPORT_POSTS_PER_RUN : MAX_POSTS_PER_RUN;
    const recentIdentities = await loadRecentTelegramIdentities(auth);
    const imageCache = new Map();

    for (const channel of channels) {
      if (remainingPosts <= 0) break;
      const username = String(channel.username || "").replace(/^@/, "").trim().toLowerCase();
      if (!/^[a-z0-9_]{5,32}$/.test(username)) {
        results.push({ username, error: "Username inválido; canal ignorado." });
        continue;
      }
      let lastProcessedId = Number(channel.ultimo_post_id || 0);
      let cursorUpdateAttempted = false;
      try {
        const pending = reimport
          ? (await fetchChannelPosts(username)).slice(-Math.min(MAX_REIMPORT_POSTS_PER_RUN, remainingPosts))
          : (await fetchNewPosts(username, lastProcessedId, today)).slice(0, remainingPosts);
        let channelDrafts = 0;

        for (const post of pending) {
          if (post.text && !postPermitidoPeloNicho(post.text, nicheFilter, advertiserModes)) {
            postsFiltered++;
            lastProcessedId = Math.max(lastProcessedId, post.id);
            postsProcessed++;
            remainingPosts--;
            continue;
          }
          if (post.text) {
            const header = NETWORK_HEADER[channel.rede_padrao] || "";
            const raw = [header, post.text].filter(Boolean).join("\n");
            const networkConfig = networks.find((item) => item.rede === channel.rede_padrao);
            const drafts = parseTelegramMessages(raw, {
              affiliate_id: networkConfig?.affiliate_id || "",
              magaluAffiliateId: networkConfig?.affiliate_id || "",
              telegramImageUrl: post.imageUrl || ""
            });
            if (drafts.length) {
              drafts.forEach((draft) => {
                draft.rede = channel.rede_padrao || draft.rede;
                if (post.imageUrl && (draft.rede !== "magalu" || draft.tipo === "produto")) {
                  draft.imagem_url = post.imageUrl;
                  draft.imagem_origem = "telegram_post";
                }
              });
              const convertedDrafts = (await convertDraftAffiliateLinks(drafts, context.env || {}, context.request, auth))
                .map(draft => ({ ...draft, marca: (draft.marca && draft.marca.trim().toLowerCase() !== String(draft.anunciante || "").trim().toLowerCase() ? draft.marca : inferirMarca(draft.titulo, draft.descricao)) || null }));
              const saved = await saveOfferDrafts(convertedDrafts, {
                auth, networks,
                recentIdentities, imageCache,
                sourceLabel: "Telegram @" + username + "/" + post.id
              });
              channelDrafts += saved.length;
              draftsProcessed += saved.length;
              draftIdentities.push(...saved.map(item => ({ origem_chave: item.origem_chave, hash_dedup: item.hash_dedup })));
            }
          }
          // Persiste o maior ID uma única vez, após concluir o lote do canal.
          lastProcessedId = Math.max(lastProcessedId, post.id);
          postsProcessed++;
          remainingPosts--;
        }

        if (!reimport && lastProcessedId > Number(channel.ultimo_post_id || 0)) {
          cursorUpdateAttempted = true;
          await updateChannelCursor(auth, channel.id, lastProcessedId);
        }
        results.push({
          username,
          novos_posts: pending.length,
          rascunhos_processados: channelDrafts,
          posts_filtrados: postsFiltered,
          ultimo_post_id: lastProcessedId,
          data_coletada: today,
          reimportacao: reimport
        });
      } catch (error) {
        // Se um post posterior falhar, persiste apenas o último post concluído.
        try {
          if (!reimport && !cursorUpdateAttempted && lastProcessedId > Number(channel.ultimo_post_id || 0)) {
            cursorUpdateAttempted = true;
            await updateChannelCursor(auth, channel.id, lastProcessedId);
          }
        } catch (cursorError) {
          console.error("Falha ao persistir cursor de @" + username + ":", cursorError?.message || cursorError);
        }
        results.push({ username, error: error?.message || "Falha ao sincronizar canal." });
      }
    }

    const autoPublishSummary = autoPublishEnabled
      ? await autoPublicarRascunhosTelegramSeguro({ auth, identities: draftIdentities, networks, syncPublishedOffer }, draftsProcessed)
      : { auto_published: 0, kept_pending: draftsProcessed, auto_publish_errors: [] };

    return json({
      ok: true,
      auto_publish_enabled: autoPublishEnabled,
      auto_published: autoPublishSummary.auto_published,
      kept_pending: autoPublishSummary.kept_pending,
      auto_publish_errors: autoPublishSummary.auto_publish_errors,
      canais: channels.length,
      posts_processados: postsProcessed,
      rascunhos_processados: draftsProcessed,
      posts_filtrados: postsFiltered,
      reimportacao: reimport,
      cursor_preservado: reimport,
      resultados: results
    });
  } catch (error) {
    const message = error?.message || "Falha na sincronização do Telegram.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401 : /obrigatório|configurad/i.test(message) ? 503 : 500;
    return json({ ok: false, error: message }, status);
  }
}
