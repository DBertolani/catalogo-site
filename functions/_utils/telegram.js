const ADMIN_EMAIL = "danilobertolani@gmail.com";
const FALLBACK_IMAGE = "https://ofertasincriveis.deab.com.br/logo.png";
const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function safeEqual(left, right) {
  const a = new TextEncoder().encode(String(left || ""));
  const b = new TextEncoder().encode(String(right || ""));
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function authorizeRequest(request, env, { allowCron = false } = {}) {
  const baseUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const anonKey = String(env.SUPABASE_ANON_KEY || "").trim();
  const serviceKey = String(env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!baseUrl || !anonKey) throw new Error("SUPABASE_URL e SUPABASE_ANON_KEY precisam estar configurados.");
  if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY é obrigatório para operações administrativas do Telegram.");

  const cronHeader = request.headers.get("x-cron-secret") || "";
  if (allowCron && env.CRON_SECRET && safeEqual(cronHeader, env.CRON_SECRET)) {
    if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY é obrigatório para execução agendada.");
    return {
      baseUrl, anonKey, serviceKey, apiKey: serviceKey,
      authorization: "Bearer " + serviceKey, mode: "cron"
    };
  }

  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  if (!token) throw new Error("Autenticação obrigatória.");
  const userResponse = await fetch(baseUrl + "/auth/v1/user", {
    headers: { apikey: anonKey, Authorization: "Bearer " + token },
    signal: AbortSignal.timeout(8000)
  });
  if (!userResponse.ok) throw new Error("Sessão Supabase inválida ou expirada.");
  const user = await userResponse.json();
  if (String(user?.email || "").trim().toLowerCase() !== ADMIN_EMAIL) {
    throw new Error("Acesso restrito ao administrador.");
  }
  return {
    baseUrl, anonKey, serviceKey, apiKey: serviceKey,
    authorization: "Bearer " + serviceKey, mode: "admin"
  };
}

export function restHeaders(auth, schema = "afiliados", extra = {}) {
  const serviceKey = String(auth?.serviceKey || "").trim();
  if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY é obrigatório para consultar ou gravar dados no schema " + schema + ".");
  return {
    apikey: serviceKey,
    Authorization: "Bearer " + serviceKey,
    Accept: "application/json",
    "Content-Type": "application/json",
    "Accept-Profile": schema,
    "Content-Profile": schema,
    ...extra
  };
}

export async function loadNetworkConfigs(auth) {
  const url = new URL(auth.baseUrl + "/rest/v1/config_redes");
  url.searchParams.set("select", "rede,nome_exibicao,affiliate_id,logo_url,sub_id_padrao,ativo");
  url.searchParams.set("ativo", "eq.true");
  const response = await fetch(url, {
    headers: restHeaders(auth, "afiliados"),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("Não foi possível consultar config_redes (" + response.status + ").");
  return response.json();
}

function safeHttpsUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (!host || host === "localhost" || host.endsWith(".local")
      || /^(?:127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)
      || host === "::1" || host.startsWith("fc") || host.startsWith("fd")) return null;
    return url;
  } catch { return null; }
}

export async function uploadImageBytes(bytes, contentType, objectPath, auth) {
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength < 1 || bytes.byteLength > 5 * 1024 * 1024) {
    throw new Error("Imagem vazia ou maior que 5 MB.");
  }
  const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
  const mime = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (!allowed.includes(mime)) throw new Error("Formato de imagem não permitido.");
  const path = objectPath.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(auth.baseUrl + "/storage/v1/object/ofertas-imagens/" + path, {
    method: "POST",
    headers: {
      apikey: auth.apiKey,
      Authorization: auth.authorization,
      "Content-Type": mime,
      "Cache-Control": "public, max-age=31536000",
      "x-upsert": "false"
    },
    body: bytes,
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    if (response.status === 409 || /already exists|duplicate/i.test(detail)) {
      return auth.baseUrl + "/storage/v1/object/public/ofertas-imagens/" + path;
    }
    throw new Error("Falha ao salvar imagem no Storage (" + response.status + "): " + detail.slice(0, 180));
  }
  return auth.baseUrl + "/storage/v1/object/public/ofertas-imagens/" + path;
}

export async function uploadTelegramImage(remoteUrl, objectPath, auth) {
  const parsed = safeHttpsUrl(remoteUrl);
  if (!parsed || !(parsed.hostname.endsWith(".telesco.pe") || parsed.hostname === "telegram.org")) {
    throw new Error("URL de imagem do Telegram não permitida.");
  }
  const response = await fetch(parsed.toString(), {
    headers: { Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8" },
    redirect: "manual",
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok || response.status >= 300) throw new Error("Não foi possível baixar a imagem do canal.");
  if (Number(response.headers.get("content-length") || 0) > 5 * 1024 * 1024) throw new Error("Imagem do canal maior que 5 MB.");
  const mime = response.headers.get("content-type") || "";
  const extension = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : mime.includes("gif") ? "gif" : "jpg";
  const finalPath = objectPath.replace(/\.img$/i, "." + extension);
  const bytes = await response.arrayBuffer();
  return uploadImageBytes(bytes, mime, finalPath, auth);
}

function decodeHtml(value) {
  return String(value || "")
    .replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">").replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

export async function resolveOfferImage({ targetUrl, network, networks, auth }) {
  const config = (networks || []).find((item) => item.rede === network);
  const logo = safeHttpsUrl(config?.logo_url)?.toString() || "";
  const target = safeHttpsUrl(targetUrl);
  if (target) {
    try {
      const timeout = AbortSignal.timeout(4000);
      let pageUrl = target;
      let response = null;
      for (let redirectCount = 0; redirectCount <= 3; redirectCount++) {
        response = await fetch(pageUrl.toString(), {
          headers: { Accept: "text/html,application/xhtml+xml" },
          redirect: "manual",
          signal: timeout
        });
        if (response.status < 300 || response.status >= 400) break;
        const location = response.headers.get("location");
        if (!location || redirectCount === 3) { response = null; break; }
        const nextUrl = safeHttpsUrl(new URL(location, pageUrl).toString());
        if (!nextUrl) { response = null; break; }
        pageUrl = nextUrl;
      }
      if (response?.ok && (response.headers.get("content-type") || "").includes("text/html")) {
        const html = (await response.text()).slice(0, 1024 * 1024);
        const tags = [...html.matchAll(/<meta\b[^>]*>/gi)].map((match) => match[0]);
        for (const tag of tags) {
          const property = (tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
          if (property.toLowerCase() !== "og:image") continue;
          const content = (tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
          if (!content) continue;
          try {
            const image = new URL(decodeHtml(content), pageUrl);
            if (image.protocol === "https:" && !image.username && !image.password) return image.toString();
          } catch { /* tenta próximo meta */ }
        }
      }
    } catch { /* o fallback é intencional quando o site não responde em 4 s */ }
  }
  return logo || FALLBACK_IMAGE;
}

async function postgrestFailure(prefix, response) {
  const detail = (await response.text().catch(() => "")).replace(/\\s+/g, " ").trim().slice(0, 240);
  return new Error(prefix + " (HTTP " + response.status + ")" + (detail ? ": " + detail : "."));
}

async function sha256(value) {
  const bytes = new TextEncoder().encode(String(value || ""));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function lookupRowsByOrigin(auth, table, originKey, select = "id,origem_chave") {
  if (!originKey) return [];
  const endpoint = new URL(auth.baseUrl + "/rest/v1/" + table);
  endpoint.searchParams.set("select", select);
  endpoint.searchParams.set("origem_chave", "eq." + originKey);
  endpoint.searchParams.set("limit", "1");
  const response = await fetch(endpoint, {
    headers: restHeaders(auth, "afiliados"),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw await postgrestFailure("Falha ao consultar " + table + " por origem_chave", response);
  return response.json();
}

async function lookupQueueByIdentity(auth, row) {
  const endpoint = new URL(auth.baseUrl + "/rest/v1/ofertas_fila");
  endpoint.searchParams.set("select", "id,status,origem_chave,hash_dedup,expira_em");
  const clauses = [];
  if (row.origem_chave) clauses.push("origem_chave.eq." + row.origem_chave);
  if (row.hash_dedup) clauses.push("hash_dedup.eq." + row.hash_dedup);
  if (!clauses.length) return [];
  endpoint.searchParams.set("or", "(" + clauses.join(",") + ")");
  endpoint.searchParams.set("limit", "2");
  const response = await fetch(endpoint, {
    headers: restHeaders(auth, "afiliados"),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw await postgrestFailure("Falha ao verificar fila por origem_chave/hash_dedup", response);
  return response.json();
}

function chooseQueueMatch(rows, row) {
  return rows.find((item) => item.hash_dedup && item.hash_dedup === row.hash_dedup)
    || rows.find((item) => item.origem_chave && item.origem_chave === row.origem_chave)
    || rows[0]
    || null;
}

async function renewQueueRow(auth, existing, row) {
  const endpoint = new URL(auth.baseUrl + "/rest/v1/ofertas_fila");
  endpoint.searchParams.set("id", "eq." + existing.id);
  const payload = {
    ...row,
    origem_chave: existing.origem_chave || row.origem_chave,
    status: existing.status || "pendente",
    expira_em: row.expira_em
  };
  let response = await fetch(endpoint, {
    method: "PATCH",
    headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000)
  });
  if (response.ok) return;
  const detail = await response.text().catch(() => "");
  if (response.status !== 409 && !/"code"\\s*:\\s*"23505"|duplicate key value violates unique constraint/i.test(detail)) {
    throw new Error("Falha ao renovar rascunho existente por duplicidade (" + response.status + "): " + detail.slice(0, 240));
  }
  // Outro registro venceu a corrida pelo hash: renova a expiração dele sem tentar
  // substituir seu conteúdo nem propagar o conflito de unicidade.
  const matches = await lookupQueueByIdentity(auth, row);
  const match = chooseQueueMatch(matches, row);
  if (!match) return;
  const expirationUrl = new URL(auth.baseUrl + "/rest/v1/ofertas_fila");
  expirationUrl.searchParams.set("id", "eq." + match.id);
  response = await fetch(expirationUrl, {
    method: "PATCH",
    headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
    body: JSON.stringify({ expira_em: row.expira_em }),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw await postgrestFailure("Falha ao renovar expiração do rascunho duplicado", response);
}


export async function syncPublishedOffer(auth, row, networkConfig = {}) {
  const payload = {
    rede: row.rede,
    anunciante: row.anunciante || "Parceiro",
    produto_id_externo: row.codigo_externo || (Array.isArray(row.codigos_produto) ? row.codigos_produto.join("+") : "") || row.origem_chave,
    titulo: row.titulo,
    categoria: row.categoria || null,
    imagem_url: row.imagem_url || null,
    preco_original: row.preco_original || null,
    preco_atual: Number(row.preco_atual) || 0,
    comissao_estimada: row.comissao_estimada == null ? null : String(row.comissao_estimada),
    link_afiliado: row.url_afiliado || row.url_original,
    sub_id: networkConfig?.sub_id_padrao || "site_ofertas",
    ativo: true,
    atualizado_em: new Date().toISOString(),
    expira_em: row.expira_em,
    origem_chave: row.origem_chave,
    badge: row.badge || null,
    codigos_produto: Array.isArray(row.codigos_produto) ? row.codigos_produto : null
  };
  const endpoint = new URL(auth.baseUrl + "/rest/v1/ofertas");
  endpoint.searchParams.set("on_conflict", "origem_chave");
  const response = await fetch(endpoint, {
    method: "POST",
    headers: restHeaders(auth, "afiliados", { Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    const duplicate = response.status === 409 || /"code"\\s*:\\s*"23505"|duplicate key value violates unique constraint/i.test(detail);
    if (!duplicate) throw new Error("Falha ao atualizar a vitrine pública da oferta (" + response.status + "): " + detail.slice(0, 180));
    const existing = await lookupRowsByOrigin(auth, "ofertas", row.origem_chave, "id,origem_chave");
    if (existing.length) {
      const expirationUrl = new URL(auth.baseUrl + "/rest/v1/ofertas");
      expirationUrl.searchParams.set("id", "eq." + existing[0].id);
      const renewed = await fetch(expirationUrl, {
        method: "PATCH",
        headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
        body: JSON.stringify({ expira_em: row.expira_em, ativo: true, atualizado_em: new Date().toISOString() }),
        signal: AbortSignal.timeout(10000)
      });
      if (!renewed.ok) throw await postgrestFailure("Falha ao renovar oferta pública duplicada", renewed);
    }
  }
}

export async function saveOfferDrafts(drafts, { auth, networks = [], importedImageUrl = "", sourceLabel = "" } = {}) {
  const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
  const payloads = await Promise.all((drafts || []).map(async (draft) => {
    const { tipo, ...row } = draft;
    const network = String(row.rede || "outros").toLowerCase();
    const networkConfig = networks.find((item) => item.rede === network);
    const targetUrl = row.url_afiliado || row.url_original || "";
    const isVitrine = network === "magalu" && tipo === "vitrine_magalu";
    let imageUrl = isVitrine ? "/assets/img/capa-magalu-vitrine.svg"
      : safeHttpsUrl(row.imagem_url)?.toString() || safeHttpsUrl(importedImageUrl)?.toString() || "";
    let imageOrigin = isVitrine ? "capa_vitrine"
      : imageUrl ? (importedImageUrl && imageUrl === safeHttpsUrl(importedImageUrl)?.toString() ? "upload_admin" : "link_colado") : "nenhuma";
    if (!imageUrl) {
      imageUrl = await resolveOfferImage({ targetUrl, network, networks, auth });
      const logoUrl = safeHttpsUrl(networkConfig?.logo_url)?.toString() || "";
      imageOrigin = logoUrl && imageUrl === logoUrl ? "logo_anunciante"
        : imageUrl === FALLBACK_IMAGE ? "logo_deab" : "pagina_oferta";
    }
    const hashSource = row.hash_dedup || [network, row.codigo_externo, row.titulo, row.cupom, targetUrl].join("|");
    const identity = network === "magalu" && isVitrine
      ? "magalu:vitrine:" + String(row.cupom || await sha256((row.codigos_produto || []).join("+"))).toLowerCase()
      : network === "magalu" && row.codigo_externo
        ? "magalu:prod:" + String(row.codigo_externo).toLowerCase()
        : network + ":hash:" + await sha256(hashSource);
    return {
      ...row,
      origem: "telegram_parser",
      rede: network,
      origem_chave: row.origem_chave || identity,
      expira_em: expiresAt,
      badge: isVitrine ? "Vitrine Magalu" : row.badge || null,
      codigos_produto: Array.isArray(row.codigos_produto) ? row.codigos_produto : null,
      imagem_url: imageUrl,
      imagem_origem: imageOrigin,
      enquadramento_imagem: row.enquadramento_imagem || "contain",
      status: "pendente",
      texto_bruto: sourceLabel ? (String(row.texto_bruto || "") + "\n[Fonte: " + sourceLabel + "]").slice(0, 12000) : row.texto_bruto || null,
      hash_dedup: await sha256(hashSource)
    };
  }));

  for (const row of payloads) {
    const networkConfig = networks.find((item) => item.rede === row.rede);
    // A fila é a única tabela que possui hash_dedup. Quando o hash já existe,
    // reutilizamos a origem_chave persistida para localizar a oferta curada/pública.
    let queueRows = await lookupQueueByIdentity(auth, row);
    let queueMatch = chooseQueueMatch(queueRows, row);
    if (queueMatch?.origem_chave) row.origem_chave = queueMatch.origem_chave;

    const curatedRows = await lookupRowsByOrigin(auth, "ofertas_curadas", row.origem_chave, "id,codigo_publico,origem_chave");
    const publicRows = await lookupRowsByOrigin(auth, "ofertas", row.origem_chave, "id,origem_chave,expira_em");

    if (curatedRows.length) {
      const updateUrl = new URL(auth.baseUrl + "/rest/v1/ofertas_curadas");
      updateUrl.searchParams.set("id", "eq." + curatedRows[0].id);
      const curatedPayload = {
        rede: row.rede, anunciante: row.anunciante, titulo: row.titulo, descricao: row.descricao,
        categoria: row.categoria, cupom: row.cupom, preco_original: row.preco_original,
        preco_atual: row.preco_atual, validade_ate: row.validade_ate,
        url_destino: row.url_afiliado || row.url_original, imagem_url: row.imagem_url,
        origem_chave: row.origem_chave, expira_em: expiresAt, badge: row.badge, codigos_produto: row.codigos_produto,
        cupons_adicionais: row.cupons_adicionais || null,
        imagem_tipo: row.badge === "Vitrine Magalu" ? "capa_vitrine" : undefined, ativo: true
      };
      const updated = await fetch(updateUrl, {
        method: "PATCH", headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
        body: JSON.stringify(curatedPayload), signal: AbortSignal.timeout(10000)
      });
      if (!updated.ok) {
        const detail = await updated.text().catch(() => "");
        const duplicate = updated.status === 409 || /"code"\\s*:\\s*"23505"|duplicate key value violates unique constraint/i.test(detail);
        if (!duplicate) throw new Error("Falha ao renovar oferta publicada (" + updated.status + "): " + detail.slice(0, 240));
        const expirationUrl = new URL(auth.baseUrl + "/rest/v1/ofertas_curadas");
        expirationUrl.searchParams.set("id", "eq." + curatedRows[0].id);
        const renewed = await fetch(expirationUrl, {
          method: "PATCH",
          headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
          body: JSON.stringify({ expira_em: expiresAt, ativo: true }),
          signal: AbortSignal.timeout(10000)
        });
        if (!renewed.ok) throw await postgrestFailure("Falha ao renovar expiração da oferta curada duplicada", renewed);
      }
      await syncPublishedOffer(auth, { ...row, expira_em: expiresAt }, networkConfig);
      if (queueMatch) await renewQueueRow(auth, queueMatch, row);
      continue;
    }

    if (publicRows.length) {
      // A oferta pública já existe mesmo que não haja mais registro curado.
      // O upsert renova expira_em sem criar uma segunda publicação.
      await syncPublishedOffer(auth, { ...row, expira_em: expiresAt }, networkConfig);
      if (queueRows.length) await renewQueueRow(auth, queueRows[0], row);
      continue;
    }

    if (queueMatch) {
      await renewQueueRow(auth, queueMatch, row);
      continue;
    }

    const inserted = await fetch(auth.baseUrl + "/rest/v1/ofertas_fila", {
      method: "POST", headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
      body: JSON.stringify(row), signal: AbortSignal.timeout(10000)
    });
    if (!inserted.ok) {
      const detail = await inserted.text().catch(() => "");
      const duplicate = inserted.status === 409 || /"code"\s*:\s*"23505"|duplicate key value violates unique constraint/i.test(detail);
      if (!duplicate) {
        throw new Error("Falha ao inserir rascunho (" + inserted.status + "): " + detail.slice(0, 240));
      }

      // Trata a corrida entre a consulta e o INSERT como duplicidade normal.
      queueRows = await lookupQueueByIdentity(auth, row);
      queueMatch = chooseQueueMatch(queueRows, row);
      if (queueMatch) {
        if (queueMatch.origem_chave) row.origem_chave = queueMatch.origem_chave;
        await renewQueueRow(auth, queueMatch, row);
      }
      continue;
    }
  }
  return payloads.map((row) => ({ titulo: row.titulo, rede: row.rede, hash_dedup: row.hash_dedup, origem_chave: row.origem_chave }));
}

export async function fetchChannelPosts(username, beforeId = null) {
  const pageUrl = new URL("https://t.me/s/" + encodeURIComponent(username));
  if (Number.isSafeInteger(Number(beforeId)) && Number(beforeId) > 0) pageUrl.searchParams.set("before", String(beforeId));
  const response = await fetch(pageUrl, {
    headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0 (compatible; DEABOffersBot/1.0)" },
    redirect: "manual",
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("Telegram respondeu HTTP " + response.status + " para @" + username + ".");
  const html = await response.text();
  const chunks = html.split(/(?=<div\b[^>]*class=["'][^"']*tgme_widget_message_wrap)/i);
  const posts = [];
  for (const chunk of chunks) {
    if (!/tgme_widget_message_wrap/.test(chunk)) continue;
    const postRef = (chunk.match(/\bdata-post=["']([^"']+)["']/i) || [])[1] || "";
    const id = Number(postRef.split("/").pop());
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const datetime = (chunk.match(/<time\b[^>]*\bdatetime=["\']([^"\']+)["\']/i) || [])[1] || "";
    const textHtml = (chunk.match(/<div\b[^>]*class=["'][^"']*tgme_widget_message_text[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) || [])[1] || "";
    const text = decodeHtml(textHtml
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li)>/gi, "\n")
      .replace(/<[^>]+>/g, " "))
      .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    const photoSection = (chunk.match(/<a\b[^>]*class=["'][^"']*tgme_widget_message_photo_wrap[^"']*["'][^>]*>/i) || [])[0] || "";
    const photoStyle = (photoSection.match(/\bstyle=["']([^"']+)["']/i) || [])[1] || "";
    const imageUrl = (photoStyle.match(/background-image\s*:\s*url\((?:["']?)([^)"']+)(?:["']?)\)/i) || [])[1] || "";
    posts.push({ id, text, datetime: decodeHtml(datetime), imageUrl: decodeHtml(imageUrl) });
  }
  const unique = new Map(posts.map((post) => [post.id, post]));
  return [...unique.values()].sort((a, b) => a.id - b.id);
}

export async function updateChannelCursor(auth, channelId, postId) {
  const endpoint = new URL(auth.baseUrl + "/rest/v1/canais_telegram");
  endpoint.searchParams.set("id", "eq." + channelId);
  const response = await fetch(endpoint, {
    method: "PATCH",
    headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
    body: JSON.stringify({ ultimo_post_id: postId, atualizado_em: new Date().toISOString() }),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("Falha ao atualizar o cursor do canal (" + response.status + ").");
}
