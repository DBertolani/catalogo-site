import { parseTelegramMessages } from "../../admin/telegram-parser.mjs";
import {
  authorizeRequest, json, restHeaders, loadNetworkConfigs, fetchChannelPosts,
  uploadTelegramImage, saveOfferDrafts, updateChannelCursor, loadRecentTelegramIdentities
} from "../_utils/telegram.js";

const MAX_CHANNELS_PER_RUN = 3;
const MAX_POSTS_PER_RUN = 8;
const MAX_PAGES_PER_CHANNEL = 3;

const NETWORK_HEADER = {
  awin: "[Awin] Lista de ofertas",
  magalu: "[Magalu]",
  lomadee: "[Lomadee]",
  shopee: "[Shopee]",
  mercadolivre: "[Mercado Livre]",
  amazon: "[Amazon]",
  outros: ""
};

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
    const [channels, networks] = await Promise.all([loadActiveChannels(auth), loadNetworkConfigs(auth)]);
    const today = dataLocalSaoPaulo(new Date());
    const results = [];
    let postsProcessed = 0;
    let draftsProcessed = 0;
    let remainingPosts = MAX_POSTS_PER_RUN;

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
        const recentIdentities = await loadRecentTelegramIdentities(auth);
        const imageCache = new Map();
        const pending = (await fetchNewPosts(username, lastProcessedId, today)).slice(0, remainingPosts);
        let channelDrafts = 0;

        for (const post of pending) {
          let permanentImageUrl = "";
          if (post.imageUrl) {
            try {
              permanentImageUrl = await uploadTelegramImage(
                post.imageUrl,
                "telegram/" + username + "/" + post.id + ".img",
                auth
              );
            } catch (imageError) {
              console.warn("Imagem do Telegram não arquivada:", username, post.id, imageError?.message || imageError);
            }
          }

          if (post.text) {
            const header = NETWORK_HEADER[channel.rede_padrao] || "";
            const raw = [header, post.text].filter(Boolean).join("\n");
            const networkConfig = networks.find((item) => item.rede === channel.rede_padrao);
            const drafts = parseTelegramMessages(raw, {
              affiliate_id: networkConfig?.affiliate_id || "",
              magaluAffiliateId: networkConfig?.affiliate_id || ""
            });
            if (drafts.length) {
              drafts.forEach((draft) => { draft.rede = channel.rede_padrao || draft.rede; });
              const saved = await saveOfferDrafts(drafts, {
                auth, networks, importedImageUrl: permanentImageUrl,
                recentIdentities, imageCache,
                sourceLabel: "Telegram @" + username + "/" + post.id
              });
              channelDrafts += saved.length;
              draftsProcessed += saved.length;
            }
          }
          // Persiste o maior ID uma única vez, após concluir o lote do canal.
          lastProcessedId = Math.max(lastProcessedId, post.id);
          postsProcessed++;
          remainingPosts--;
        }

        if (lastProcessedId > Number(channel.ultimo_post_id || 0)) {
          cursorUpdateAttempted = true;
          await updateChannelCursor(auth, channel.id, lastProcessedId);
        }
        results.push({
          username,
          novos_posts: pending.length,
          rascunhos_processados: channelDrafts,
          ultimo_post_id: lastProcessedId,
          data_coletada: today
        });
      } catch (error) {
        // Se um post posterior falhar, persiste apenas o último post concluído.
        try {
          if (!cursorUpdateAttempted && lastProcessedId > Number(channel.ultimo_post_id || 0)) {
            cursorUpdateAttempted = true;
            await updateChannelCursor(auth, channel.id, lastProcessedId);
          }
        } catch (cursorError) {
          console.error("Falha ao persistir cursor de @" + username + ":", cursorError?.message || cursorError);
        }
        results.push({ username, error: error?.message || "Falha ao sincronizar canal." });
      }
    }

    return json({
      ok: true,
      canais: channels.length,
      posts_processados: postsProcessed,
      rascunhos_processados: draftsProcessed,
      resultados: results
    });
  } catch (error) {
    const message = error?.message || "Falha na sincronização do Telegram.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401 : /obrigatório|configurad/i.test(message) ? 503 : 500;
    return json({ ok: false, error: message }, status);
  }
}
