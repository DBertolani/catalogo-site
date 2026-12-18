import "../shared/image-fit.js";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
import { inferirMarca } from "../shared/brand-utils.mjs";
import { parseTelegramMessages, gerarCodigoPublico, sha256Hex } from "./telegram-parser.mjs";
import {
  persistPublishedOffer, removePublishedOffer as removePublishedOfferRecord,
  prepararRascunhoParaPublicacao, publicarSelecionadosDaFila, excluirSelecionadosDaFila
} from "./published-offers.mjs";

const $ = (id) => document.getElementById(id);
const FALLBACK_IMAGE = "https://ofertasincriveis.deab.com.br/logo.png";
const ADMIN_EMAIL = "danilobertolani@gmail.com";
const NETWORKS = ["awin", "magalu", "lomadee", "shopee", "mercadolivre", "amazon", "outros"];
let supabase = null;
let session = null;
let queueRows = [];
let publishedRows = [];
const selectedQueueIds = new Set();
let parsedRows = [];
let networkRows = [];
let currentQueueRow = null;
let currentPublishedRow = null;
let uploadedImageUrl = "";
let importedAffiliate = null;
let imageEnrichmentCooldownTimer = null;
let storeLogoObjectUrl = "";

function status(target, message, kind = "") {
  const node = $(target);
  node.textContent = message || "";
  node.className = "status" + (kind ? " " + kind : "") + (message ? "" : " hidden");
}
function escapeUrl(value, httpsOnly = false) {
  try {
    const url = new URL(String(value || "").trim());
    if (httpsOnly ? url.protocol !== "https:" : !["https:", "http:"].includes(url.protocol)) return "";
    if (url.username || url.password) return "";
    return url.toString();
  } catch { return ""; }
}
function numberOrNull(value) {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function setTab(name) {
  document.querySelectorAll(".tab").forEach((button) => button.setAttribute("aria-selected", String(button.dataset.tab === name)));
  document.querySelectorAll(".section").forEach((section) => section.classList.toggle("active", section.id === "section-" + name));
  if (name === "networks" && session) loadLomadeeAdvertisers().catch(handleError);
}
function requireSession() {
  if (!session?.access_token || !supabase) throw new Error("Sua sessão expirou. Entre novamente para continuar.");
  if (!isAdminSession(session)) throw new Error("Acesso restrito ao administrador.");
}
async function refreshSession() {
  requireSession();
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  session = data.session;
  if (!session) throw new Error("Sessão não encontrada. Faça login novamente.");
  if (!isAdminSession(session)) {
    session = null;
    $("adminView").classList.add("hidden");
    $("loginView").classList.remove("hidden");
    status("loginStatus", "Acesso restrito ao administrador.", "error");
    await supabase.auth.signOut();
    throw new Error("Acesso restrito ao administrador.");
  }
  return session;
}
function networkConfig(rede) {
  return networkRows.find((item) => item.rede === rede) || {};
}
function imageForPreview() {
  const manual = escapeUrl($("imageUrl").value, true);
  const uploaded = escapeUrl(uploadedImageUrl, true);
  const fromQueue = currentQueueRow?.imagem_url === "/assets/img/capa-magalu-vitrine.svg" ? currentQueueRow.imagem_url : escapeUrl(currentQueueRow?.imagem_url, true);
  const logo = escapeUrl(networkConfig($("offerNetwork").value).logo_url, true);
  return manual || uploaded || fromQueue || logo || FALLBACK_IMAGE;
}
function updateImagePreview() {
  const preview = $("imagePreview");
  const previewUrl = imageForPreview();
  const metadata = { ...(currentQueueRow || {}), logo_url: networkConfig($("offerNetwork").value).logo_url || currentQueueRow?.logo_url || "" };
  if (window.DEABImageFit.isLogoImage(previewUrl, metadata) || window.DEABImageFit.isTelegramPost({ imagem_url: previewUrl })) $("imageFit").value = "contain";
  window.DEABImageFit.applyImageFit(preview, previewUrl, metadata, $("imageFit").value || "contain");
  preview.src = previewUrl;
  preview.onerror = () => { preview.onerror = null; window.DEABImageFit.applyImageFit(preview, FALLBACK_IMAGE, { imagem_tipo: "logo_deab" }, "contain"); preview.src = FALLBACK_IMAGE; };
}
function fillEditor(row = {}) {
  currentPublishedRow = row._published === true ? row : null;
  currentQueueRow = Object.keys(row).length ? row : null;
  uploadedImageUrl = row.imagem_origem === "upload_admin" ? (row.imagem_url || "") : "";
  importedAffiliate = null;
  $("queueId").value = currentPublishedRow ? "" : (row.id || "");
  $("offerTitle").value = row.titulo || "";
  $("offerStore").value = row.anunciante || "";
  $("offerBrand").value = row.marca || inferirMarca(row.titulo, row.anunciante) || "";
  $("offerNetwork").value = NETWORKS.includes(row.rede) ? row.rede : "awin";
  $("externalCode").value = row.codigo_externo || "";
  $("originalPrice").value = row.preco_original ?? "";
  $("currentPrice").value = row.preco_atual ?? "";
  $("coupon").value = row.cupom || "";
  $("offerDescription").value = row.descricao || row.detalhes || "";
  $("validUntil").value = row.validade_ate || "";
  $("offerCategory").value = row.categoria || "";
  $("offerExpiresAt").value = row.expira_em ? new Date(row.expira_em).toISOString().slice(0,16) : "";
  $("offerActive").checked = row.ativo !== false;
  $("destinationUrl").value = row.url_afiliado || row.url_original || row.url_destino || "";
  $("imageUrl").value = row.imagem_origem === "link_colado" || (!row.id && row.imagem_url) ? row.imagem_url || "" : "";
  $("imageFile").value = "";
  $("imageFit").value = window.DEABImageFit.isLogoImage(row.imagem_url, row) || window.DEABImageFit.isTelegramPost({ imagem_url: row.imagem_url }) ? "contain" : (row.enquadramento_imagem || "contain");
  const typeMarker = (String(row.tipo_oferta || "") + " " + String(row.badge || "")).replace(/[_-]+/g, " ");
  const explicitIndividual = /produto individual/i.test(typeMarker);
  $("offerType").value = (/vitrine|promo[cç][aã]o geral|aviso_categoria|cupom categoria/i.test(typeMarker)
    || (!explicitIndividual && !(Number(row.preco_atual) > 0))) ? "promocao_geral" : "produto_individual";
  $("offerType").dataset.manual = "false";
  $("pinTop").checked = Boolean(row.fixar_topo);
  $("editorHint").textContent = currentPublishedRow ? "Editando oferta publicada " + (row.codigo_publico || row.id) : row.id ? "Editando rascunho da fila " + row.id : "Nova oferta manual.";
  updateImagePreview();
}
async function loadQueue() {
  await refreshSession();
  const { data, error } = await supabase.from("ofertas_fila")
    .select("*").eq("status", "pendente").order("created_at", { ascending: false }).limit(120);
  if (error) throw error;
  queueRows = data || [];
  renderQueue();
}
function validadeRestante(expiraEm) {
  if (!expiraEm) return "Sem validade automática";
  const restante = new Date(expiraEm).getTime() - Date.now();
  if (!Number.isFinite(restante) || restante <= 0) return "Expirada";
  return "Expira em " + Math.ceil(restante / 3600000) + "h";
}
function normalizeStoreLookup(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "");
}
async function loadPublishedOffers() {
  await refreshSession();
  const { data, error } = await supabase.from("ofertas_curadas")
    .select("*").order("updated_at", { ascending: false }).limit(200);
  if (error) throw error;
  const curatedRows = data || [];
  const origins = [...new Set(curatedRows.map((row) => row.origem_chave).filter(Boolean))];
  const urls = [...new Set(curatedRows.map((row) => row.url_destino).filter(Boolean))];
  const lookups = await Promise.all([
    origins.length ? supabase.from("ofertas").select("*").in("origem_chave", origins) : Promise.resolve({ data: [], error: null }),
    urls.length ? supabase.from("ofertas").select("*").in("link_afiliado", urls) : Promise.resolve({ data: [], error: null }),
    origins.length ? supabase.from("ofertas_fila").select("*").in("origem_chave", origins) : Promise.resolve({ data: [], error: null }),
    storeLogoRequest("GET").catch(() => ({ stores: [] }))
  ]);
  for (const lookup of lookups.slice(0, 3)) if (lookup.error) throw lookup.error;
  const publicRows = [...(lookups[0].data || []), ...(lookups[1].data || [])];
  const queueRows = lookups[2].data || [];
  const storeRows = lookups[3].stores || [];
  const queueByOrigin = new Map();
  queueRows.forEach(row => {
    const key = String(row.origem_chave || "").toLowerCase();
    if (key && (!queueByOrigin.has(key) || window.DEABImageFit.isTelegramPost(row))) queueByOrigin.set(key, row);
  });
  const byOrigin = new Map(), byUrl = new Map();
  publicRows.forEach((row) => {
    if (row.origem_chave && !byOrigin.has(String(row.origem_chave).toLowerCase())) byOrigin.set(String(row.origem_chave).toLowerCase(), row);
    const normalized = normalizeOfferUrl(row.link_afiliado);
    if (normalized && !byUrl.has(normalized)) byUrl.set(normalized, row);
  });
  const imageTypes = { manual_upload: "upload_admin", manual_url: "link_colado", telegram_post: "telegram_post", promocao: "pagina_oferta", logo_anunciante: "logo_anunciante", capa_vitrine: "capa_vitrine", logo_deab: "logo_deab" };
  publishedRows = curatedRows.map((row) => {
    const publicRow = (row.origem_chave && byOrigin.get(String(row.origem_chave).toLowerCase()))
      || (row.url_destino && byUrl.get(normalizeOfferUrl(row.url_destino))) || null;
    const advertiserKey = normalizeStoreLookup(row.anunciante);
    const store = storeRows.find(item => [item.anunciante_chave, item.anunciante_nome]
      .some(value => normalizeStoreLookup(value) === advertiserKey && advertiserKey))
      || (/xiaomi|redmi|poco|robot\s*vacuum|s40c|mibrasil|dlcomercio/i.test([row.anunciante, row.titulo, row.url_destino].join(" "))
        ? storeRows.find(item => normalizeStoreLookup(item.anunciante_chave) === "dlcomercioeindustriadeprodutoseletronicoslt") : null);
    const friendlyName = store?.nome_amigavel || row.anunciante || "";
    const queueRow = queueByOrigin.get(String(row.origem_chave || "").toLowerCase()) || null;
    const preferredImage = window.DEABImageFit.preferredOfferImage(row, publicRow, queueRow);
    const preferredType = preferredImage?.imagem_tipo || preferredImage?.imagem_origem || "";
    const mappedOrigin = imageTypes[preferredType] || (window.DEABImageFit.isTelegramPost(preferredImage) ? "telegram_post" : "promocao");
    const preferredUrl = preferredImage?.imagem_url || "";
    const logoImage = window.DEABImageFit.isLogoImage(preferredUrl, { ...preferredImage, imagem_tipo: preferredType, logo_url: store?.logo_url || "" });
    return {
      ...row, anunciante: friendlyName, nome_amigavel: store?.nome_amigavel || "",
      logo_url: store?.logo_url || "", _published: true, _publicId: publicRow?.id || null, _publicRow: publicRow,
      origem: row.origem_chave ? "telegram_parser" : "manual",
      codigo_externo: publicRow?.produto_id_externo || row.codigos_produto?.[0] || "",
      url_afiliado: row.url_destino, imagem_url: preferredUrl || "", imagem_origem: mappedOrigin,
      imagem_tipo: preferredType, imagemEhLogo: logoImage,
      enquadramento_imagem: logoImage ? "contain" : (preferredImage?.enquadramento_imagem || row.enquadramento_imagem || "contain")
    };
  });
  renderPublishedOffers();
}
function normalizeOfferUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    return url.toString();
  } catch { return ""; }
}
function ofertaPublicadaExpirada(row, agora = Date.now()) {
  if (row?.ativo !== true) return true;
  if (row?.expira_em) {
    const operacional = Date.parse(row.expira_em);
    if (Number.isFinite(operacional) && operacional <= agora) return true;
  }
  if (row?.validade_ate) {
    const civil = Date.parse(String(row.validade_ate).slice(0, 10) + "T23:59:59.999-03:00");
    if (Number.isFinite(civil) && civil <= agora) return true;
  }
  return false;
}
function renderPublishedOffers() {
  const root = $("publishedList");
  if (!root) return;
  root.replaceChildren();
  const query = String($("publishedSearch")?.value || "").toLowerCase().trim();
  const filter = $("publishedStatusFilter")?.value || "todas";
  const filtradas = publishedRows.filter(row => {
    const codigo = [row.codigo_externo, row.produto_id_externo, row.codigo_publico,
      ...(Array.isArray(row.codigos_produto) ? row.codigos_produto : [])].filter(Boolean).join(" ");
    const haystack = [row.titulo, row.anunciante, row.rede, codigo].join(" ").toLowerCase();
    if (query && !haystack.includes(query)) return false;
    const expirada = ofertaPublicadaExpirada(row);
    if (filter === "vigentes" && expirada) return false;
    if (filter === "expiradas" && !expirada) return false;
    return true;
  });
  const counter = $("publishedCount");
  if (counter) counter.textContent = filtradas.length + " / " + publishedRows.length;
  if (!filtradas.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = publishedRows.length ? "Nenhuma oferta corresponde à busca e ao filtro selecionados." : "Nenhuma oferta publicada na curadoria.";
    root.appendChild(empty);
    return;
  }
  filtradas.forEach((row) => {
    const card = document.createElement("article");
    card.className = "queue-item";
    card.style.cursor = "default";
    const title = document.createElement("h3");
    title.textContent = row.titulo || "Oferta sem título";
    if (row.imagem_url) {
      const image = document.createElement("img");
      image.src = row.imagem_url;
      image.alt = "Imagem de " + (row.titulo || "oferta");
      image.loading = "lazy";
      image.referrerPolicy = "no-referrer";
      image.style.cssText = "width:100%;max-height:120px;border-radius:8px;margin-bottom:8px";
      window.DEABImageFit.applyImageFit(image, row.imagem_url, row, row.enquadramento_imagem || "contain");
      image.onerror = () => {
        image.remove();
        const fallback = document.createElement("span");
        fallback.className = "muted small image-fallback";
        fallback.textContent = "Imagem indisponível";
        card.insertBefore(fallback, title);
      };
      card.appendChild(image);
    }
    const meta = document.createElement("p");
    meta.textContent = [row.rede, row.anunciante, row.codigo_externo || row.produto_id_externo || row.codigo_publico || "", row.cupom ? "Cupom " + row.cupom : ""].filter(Boolean).join(" · ");
    const expiry = document.createElement("p");
    expiry.className = "muted small";
    expiry.textContent = ofertaPublicadaExpirada(row) ? "Expirada ou inativa" : validadeRestante(row.expira_em);
    const actions = document.createElement("div");
    actions.className = "row published-actions";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "btn secondary fit";
    edit.textContent = "Editar";
    edit.addEventListener("click", () => { fillEditor(row); setTab("editor"); });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn danger fit";
    remove.textContent = "Remover";
    remove.addEventListener("click", () => removePublishedOffer(row).catch(handleError));
    actions.append(edit, remove);
    card.append(title, meta, expiry, actions);
    root.appendChild(card);
  });
}
async function removePublishedOffer(row) {
  await refreshSession();
  if (!window.confirm("Remover definitivamente esta oferta da curadoria e do catálogo público?")) return;
  await removePublishedOfferRecord(supabase, { curatedId: row.id, publicId: row._publicId || null });
  await loadPublishedOffers();
  status("appStatus", "Oferta removida da curadoria e do catálogo público.", "success");
}

async function clearPendingQueue() {
  const activeSession = await refreshSession();
  if (!window.confirm("Remover todos os rascunhos pendentes e reiniciar a leitura dos canais ativos?")) return;
  const response = await fetch("/api/clear-telegram-pending", {
    method: "POST",
    headers: { Authorization: "Bearer " + activeSession.access_token, "Content-Type": "application/json" },
    body: "{}",
    cache: "no-store"
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || "Falha ao limpar a fila do Telegram.");
  await Promise.all([loadQueue(), loadTelegramChannels()]);
  const removed = Number(result.result?.rascunhos_removidos || 0);
  const channels = Number(result.result?.canais_reiniciados || 0);
  status("appStatus", removed + " rascunho(s) pendente(s) removido(s); " + channels + " canal(is) ativo(s) reiniciado(s).", "success");
}
function atualizarSelecaoFila() {
  const total = selectedQueueIds.size;
  $("selectedQueueCount").textContent = total + " selecionado(s)";
  $("publishSelectedQueueButton").disabled = total === 0;
  $("deleteSelectedQueueButton").disabled = total === 0;
  $("selectAllQueueButton").textContent = queueRows.length && total === queueRows.length ? "Desmarcar todos" : "Selecionar todos";
}
function renderQueue() {
  const list = $("queueList");
  if (!list) return;
  list.replaceChildren();
  const query = String($("queueSearch")?.value || "").toLowerCase().trim();
  const filteredRows = queueRows.filter(row => {
    const codes = [row.codigo_externo, row.produto_id_externo, row.codigo_publico,
      ...(Array.isArray(row.codigos_produto) ? row.codigos_produto : [])].filter(Boolean).join(" ");
    const haystack = [row.titulo, row.anunciante, row.rede, codes].join(" ").toLowerCase();
    return !query || haystack.includes(query);
  });
  const counter = $("queueCount");
  if (counter) counter.textContent = filteredRows.length + " / " + queueRows.length;
  if (!queueRows.length || !filteredRows.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = queueRows.length ? "Nenhum rascunho corresponde à busca." : "A fila está vazia. Cole mensagens acima ou crie uma oferta manual.";
    list.appendChild(empty);
    if (!queueRows.length) selectedQueueIds.clear();
    atualizarSelecaoFila();
    return;
  }
  const idsAtuais = new Set(queueRows.map(row => String(row.id)));
  [...selectedQueueIds].forEach(id => { if (!idsAtuais.has(id)) selectedQueueIds.delete(id); });
  filteredRows.forEach(row => {
    const wrapper = document.createElement("div");
    wrapper.className = "queue-item-row";
    wrapper.style.cssText = "display:flex;align-items:flex-start;gap:10px;margin-top:10px";
    const selection = document.createElement("label");
    selection.className = "check";
    selection.style.cssText = "padding:12px 2px;flex:0 0 auto";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selectedQueueIds.has(String(row.id));
    checkbox.setAttribute("aria-label", "Selecionar " + (row.titulo || "oferta"));
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selectedQueueIds.add(String(row.id));
      else selectedQueueIds.delete(String(row.id));
      atualizarSelecaoFila();
    });
    selection.append(checkbox);
    const card = document.createElement("button");
    card.type = "button";
    card.className = "queue-item";
    card.style.width = "100%";
    card.style.textAlign = "left";
    const title = document.createElement("h3");
    title.textContent = row.titulo || "Oferta sem título";
    const queueImageUrl = String(row.imagem_url || row.imagem || "").trim();
    const safeQueueImageUrl = queueImageUrl === "/assets/img/capa-magalu-vitrine.svg" ? queueImageUrl : escapeUrl(queueImageUrl);
    if (safeQueueImageUrl) {
      const image = document.createElement("img");
      image.src = safeQueueImageUrl;
      image.alt = "Imagem de " + (row.titulo || "oferta");
      image.loading = "lazy";
      image.referrerPolicy = "no-referrer";
      image.style.cssText = "width:100%;max-height:120px;object-fit:" + (row.badge === "Vitrine Magalu" ? "cover" : "contain") + ";border-radius:8px;margin-bottom:8px";
      card.appendChild(image);
    }
    const meta = document.createElement("p");
    meta.textContent = [row.rede, row.anunciante, row.status, row.cupom ? "Cupom " + row.cupom : ""].filter(Boolean).join(" · ");
    const price = document.createElement("p");
    price.textContent = row.preco_atual > 0 ? "Por R$ " + Number(row.preco_atual).toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : "Consulte na loja";
    const expiry = document.createElement("p");
    expiry.className = "muted small";
    expiry.textContent = validadeRestante(row.expira_em);
    card.append(title, meta, price, expiry);
    if (row.badge && row.badge !== "Vitrine Magalu") {
      const affiliateBadge = document.createElement("span");
      affiliateBadge.className = "tag";
      affiliateBadge.textContent = row.badge;
      card.appendChild(affiliateBadge);
    }
    card.addEventListener("click", () => { fillEditor(row); setTab("editor"); });
    wrapper.append(selection, card);
    list.appendChild(wrapper);
  });
  atualizarSelecaoFila();
}
async function loadTelegramChannels() {
  await refreshSession();
  const { data, error } = await supabase.from("canais_telegram")
    .select("id,nome,username,rede_padrao,ultimo_post_id,ativo,atualizado_em")
    .order("username", { ascending: true });
  if (error) {
    const root = $("telegramChannelsList");
    root.replaceChildren();
    const notice = document.createElement("p");
    notice.className = "muted";
    notice.textContent = "A tabela afiliados.canais_telegram ainda não está disponível. Execute a migration SQL antes de cadastrar canais.";
    root.appendChild(notice);
    $("telegramSyncStatus").textContent = "Aguardando criação da tabela canais_telegram.";
    return;
  }
  const channels = data || [];
  if (!channels.some((item) => String(item.username || "").replace(/^@/, "").toLowerCase() === "ofertaslomadee")) {
    const { error: seedError } = await supabase.from("canais_telegram").insert({
      nome: "Ofertas Lomadee", username: "ofertaslomadee", rede_padrao: "lomadee", ativo: true
    });
    if (!seedError) { await loadTelegramChannels(); return; }
    if (seedError.code !== "23505") throw seedError;
  }
  renderTelegramChannels(channels);
}
function renderTelegramChannels(rows) {
  const root = $("telegramChannelsList");
  root.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "Nenhum canal cadastrado. Adicione um @username público para começar.";
    root.appendChild(empty);
    return;
  }
  rows.forEach((row) => {
    const card = document.createElement("article");
    card.className = "network-card";
    card.style.marginTop = "10px";
    const heading = document.createElement("strong");
    heading.textContent = "@" + row.username + " · " + row.rede_padrao;
    const meta = document.createElement("p");
    meta.className = "muted small";
    meta.textContent = "Última postagem coletada: " + Number(row.ultimo_post_id || 0).toLocaleString("pt-BR")
      + (row.atualizado_em ? " · Atualizado em " + new Date(row.atualizado_em).toLocaleString("pt-BR") : "");
    const actions = document.createElement("div");
    actions.className = "row";
    const activeLabel = document.createElement("label");
    activeLabel.className = "check";
    const active = document.createElement("input");
    active.type = "checkbox";
    active.checked = row.ativo === true;
    active.addEventListener("change", async () => {
      try {
        await refreshSession();
        const { error } = await supabase.from("canais_telegram").update({ ativo: active.checked }).eq("id", row.id);
        if (error) throw error;
        status("appStatus", "Canal @" + row.username + (active.checked ? " ativado." : " pausado."), "success");
      } catch (error) {
        active.checked = !active.checked;
        handleError(error);
      }
    });
    activeLabel.append(active, document.createTextNode(" Ativo"));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn danger fit";
    remove.textContent = "Remover";
    remove.addEventListener("click", async () => {
      if (!window.confirm("Remover o canal @" + row.username + " da coleta automática?")) return;
      try {
        await refreshSession();
        const { error } = await supabase.from("canais_telegram").delete().eq("id", row.id);
        if (error) throw error;
        await loadTelegramChannels();
        status("appStatus", "Canal @" + row.username + " removido.", "success");
      } catch (error) { handleError(error); }
    });
    actions.append(activeLabel, remove);
    card.append(heading, meta, actions);
    root.appendChild(card);
  });
}
async function addTelegramChannel() {
  await refreshSession();
  const username = $("telegramChannelUsername").value.trim().replace(/^@+/, "").toLowerCase();
  const network = $("telegramChannelNetwork").value;
  if (!/^[a-z0-9_]{5,32}$/.test(username)) throw new Error("Informe um @username público válido (5 a 32 letras, números ou _).");
  const { error } = await supabase.from("canais_telegram").insert({
    nome: username,
    username,
    rede_padrao: network,
    ativo: true
  });
  if (error) {
    if (error.code === "23505") throw new Error("Este canal já está cadastrado.");
    throw error;
  }
  $("telegramChannelUsername").value = "";
  await loadTelegramChannels();
  status("appStatus", "Canal @" + username + " cadastrado para coleta automática.", "success");
}
async function syncTelegramChannels() {
  const activeSession = await refreshSession();
  const button = $("syncTelegramChannelsButton");
  button.disabled = true;
  $("telegramSyncStatus").textContent = "Consultando canais públicos...";
  try {
    const headers = { Authorization: "Bearer " + activeSession.access_token, "Content-Type": "application/json" };
    const channelsResponse = await fetch("/api/telegram-active-channels", { headers, cache: "no-store" });
    const channelData = await channelsResponse.json();
    if (!channelsResponse.ok || !channelData.ok) throw new Error(channelData.error || "Falha ao consultar canais ativos.");
    const channels = Array.isArray(channelData.channels) ? channelData.channels : [];
    let totalPosts = 0;
    let totalDrafts = 0;
    const errors = [];
    for (const channel of channels) {
      const username = String(channel.username || "").replace(/^@/, "").trim().toLowerCase();
      if (!username) continue;
      try {
        const response = await fetch("/api/sync-telegram-channels?username=" + encodeURIComponent(username), {
          method: "POST", headers, body: "{}", cache: "no-store"
        });
        const result = await response.json();
        if (!response.ok || !result.ok) throw new Error(result.error || "Falha ao sincronizar o canal.");
        totalPosts += Number(result.posts_processados || 0);
        totalDrafts += Number(result.rascunhos_processados || 0);
        for (const item of result.resultados || []) {
          if (item.error) errors.push("@" + item.username + ": " + item.error);
        }
      } catch (error) {
        errors.push("@" + username + ": " + (error?.message || "Falha ao sincronizar."));
      }
    }
    $("telegramSyncStatus").textContent = totalPosts + " postagem(ns), " + totalDrafts + " rascunho(s) processado(s).";
    status("appStatus", "Sincronização concluída: " + totalPosts + " postagem(ns) analisada(s), "
      + totalDrafts + " rascunho(s) enviados à fila."
      + (errors.length ? " Canais com erro: " + errors.join("; ") : ""), errors.length ? "error" : "success");
    await Promise.all([loadQueue(), loadTelegramChannels()]);
    await reprocessMagaluImages();
  } finally {
    button.disabled = false;
  }
}

async function reimportRecentTelegramPosts() {
  const activeSession = await refreshSession();
  const button = $("reimportTelegramPostsButton");
  button.disabled = true;
  $("telegramSyncStatus").textContent = "Consultando canais ativos para reler até 15 postagens por canal...";
  try {
    const headers = { Authorization: "Bearer " + activeSession.access_token, "Content-Type": "application/json" };
    const channelsResponse = await fetch("/api/telegram-active-channels", { headers, cache: "no-store" });
    const channelData = await channelsResponse.json();
    if (!channelsResponse.ok || !channelData.ok) throw new Error(channelData.error || "Falha ao consultar canais ativos.");
    const channels = Array.isArray(channelData.channels) ? channelData.channels : [];
    let totalPosts = 0;
    let totalDrafts = 0;
    const errors = [];
    for (const channel of channels) {
      const username = String(channel.username || "").replace(/^@/, "").trim().toLowerCase();
      if (!username) continue;
      $("telegramSyncStatus").textContent = "Reimportando @" + username + " (até 15 postagens, sem alterar cursor)...";
      try {
        const response = await fetch("/api/sync-telegram-channels?username=" + encodeURIComponent(username) + "&reimport=true", {
          method: "POST", headers, body: "{}", cache: "no-store"
        });
        const result = await response.json();
        if (!response.ok || !result.ok) throw new Error(result.error || "Falha ao reimportar canal.");
        totalPosts += Number(result.posts_processados || 0);
        totalDrafts += Number(result.rascunhos_processados || 0);
        for (const item of result.resultados || []) {
          if (item.error) errors.push("@" + item.username + ": " + item.error);
        }
      } catch (error) {
        errors.push("@" + username + ": " + (error?.message || "Falha ao reimportar."));
      }
    }
    $("telegramSyncStatus").textContent = "Reimportação: " + totalPosts + " postagem(ns), "
      + totalDrafts + " rascunho(s). Cursores preservados.";
    status("appStatus", "Reimportação concluída para " + channels.length + " canal(is), sem avançar os cursores Telegram."
      + (errors.length ? " Canais com erro: " + errors.join("; ") : ""), errors.length ? "error" : "success");
    await Promise.all([loadQueue(), loadTelegramChannels()]);
  } finally { button.disabled = false; }
}
async function reprocessMagaluImages() {
  const activeSession = await refreshSession();
  const button = $("reprocessMagaluImagesButton");
  button.disabled = true;
  $("telegramSyncStatus").textContent = "Preparando reprocessamento das imagens Magalu...";
  const skipped = new Set();
  let updated = 0;
  let failed = 0;
  const failures = [];
  try {
    let done = false;
    while (!done) {
      const response = await fetch("/api/reprocess-magalu-images", {
        method: "POST",
        headers: { Authorization: "Bearer " + activeSession.access_token, "Content-Type": "application/json" },
        body: JSON.stringify({ skip: [...skipped] }),
        cache: "no-store"
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "Falha ao restaurar imagens Magalu.");
      updated += Number(result.updated ?? result.atualizados ?? 0);
      failed += Number(result.failed ?? result.sem_imagem ?? 0);
      (result.falhas || []).forEach((item) => {
        if (item.link) skipped.add(item.link);
        failures.push(item);
      });
      const remaining = Number(result.remaining || 0);
      done = result.done === true;
      $("telegramSyncStatus").textContent = done
        ? "Concluído: " + updated + " imagem(ns) restaurada(s), " + failed + " sem imagem oficial."
        : "Processando lote... " + remaining + " restantes · " + updated + " atualizados · " + failed + " sem imagem.";
      if (!done && !result.updated && !result.failed && !remaining) {
        throw new Error("O reprocessador não avançou; execução interrompida para evitar loop infinito.");
      }
    }
    status("appStatus", "Reprocessamento Magalu concluído: " + updated + " produto(s) atualizado(s)." +
      (failures.length ? " Sem imagem oficial: " + failures.map((item) => item.titulo + ": " + item.error).join("; ") : ""), failures.length ? "error" : "success");
  } finally {
    button.disabled = false;
  }
}

function showImageEnrichmentNotice(message, workflowUrl, kind = "success") {
  const notice = $("imageEnrichmentStatus");
  if (!notice) return;
  const safeWorkflowUrl = escapeUrl(workflowUrl, true);
  const actionsUrl = safeWorkflowUrl === "https://github.com/DBertolani/catalogo-site/actions/workflows/enrich-offer-images.yml"
    ? safeWorkflowUrl
    : "https://github.com/DBertolani/catalogo-site/actions/workflows/enrich-offer-images.yml";
  notice.replaceChildren();
  notice.className = "image-enrichment-notice" + (kind === "error" ? " error" : "");
  const text = document.createElement("p");
  text.className = "image-enrichment-message";
  text.textContent = message || "Acompanhe a atualização pelo link abaixo.";
  const link = document.createElement("a");
  link.className = "btn secondary image-enrichment-link";
  link.href = actionsUrl;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Acompanhar execução";
  notice.append(text, link);
}
function startImageEnrichmentCooldown(button, seconds = 45) {
  if (imageEnrichmentCooldownTimer) clearInterval(imageEnrichmentCooldownTimer);
  const until = Date.now() + seconds * 1000;
  const tick = () => {
    const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    if (remaining > 0) {
      button.disabled = true;
      button.textContent = "Em execução · " + remaining + "s";
      return;
    }
    clearInterval(imageEnrichmentCooldownTimer);
    imageEnrichmentCooldownTimer = null;
    button.disabled = false;
    button.textContent = "Enriquecer fotos do catálogo";
  };
  tick();
  imageEnrichmentCooldownTimer = setInterval(tick, 1000);
}
async function reprocessPendingImages() {
  const button = $("reprocessPendingImagesButton");
  const progress = $("telegramSyncStatus");
  if (!button || button.disabled) return;
  button.disabled = true;
  button.textContent = "Iniciando...";
  progress.textContent = "Preparando a atualização das imagens...";
  const actionsUrl = "https://github.com/DBertolani/catalogo-site/actions/workflows/enrich-offer-images.yml";
  try {
    const active = await refreshSession();
    const response = await fetch("/api/reprocess-pending-images", {
      method: "POST",
      headers: { Authorization: "Bearer " + active.access_token, "Content-Type": "application/json" },
      body: JSON.stringify({ force_recheck: false }),
      cache: "no-store"
    });
    const type = response.headers.get("content-type") || "";
    const raw = await response.text();
    if (!/application\/(?:[\w.+-]*\+)?json/i.test(type)) {
      throw new Error("Resposta inesperada do servidor (HTTP " + response.status + ").");
    }
    let result;
    try { result = raw ? JSON.parse(raw) : {}; }
    catch { throw new Error("Resposta inválida do servidor (HTTP " + response.status + ")."); }
    const workflowUrl = result.workflow_url || actionsUrl;
    if (!response.ok || !result.ok) {
      const message = result.message || result.error || "Não foi possível iniciar a atualização.";
      progress.textContent = message;
      showImageEnrichmentNotice(message, workflowUrl, "error");
      status("appStatus", message, "error");
      button.disabled = false;
      button.textContent = "Enriquecer fotos do catálogo";
      return;
    }
    const message = result.message || "Atualização de imagens iniciada em segundo plano.";
    progress.textContent = "Atualização iniciada. Recarregue a fila após alguns minutos.";
    showImageEnrichmentNotice(message, workflowUrl, "success");
    status("appStatus", message, "success");
    startImageEnrichmentCooldown(button, 45);
  } catch (error) {
    const message = error?.message || "Não foi possível iniciar a atualização.";
    progress.textContent = message;
    showImageEnrichmentNotice(message, actionsUrl, "error");
    status("appStatus", message, "error");
    button.disabled = false;
    button.textContent = "Enriquecer fotos do catálogo";
  }
}

async function loadNetworks() {
  await refreshSession();
  const { data, error } = await supabase.from("config_redes")
    .select("id,rede,nome_exibicao,ativo,prioridade,affiliate_id,sub_id_padrao,logo_url,observacoes")
    .order("prioridade", { ascending: true });
  if (error) throw error;
  networkRows = data || [];
  renderNetworks();
}
function makeField(labelText, value, type = "text", key = "") {
  const wrap = document.createElement("div");
  wrap.className = "field";
  const label = document.createElement("label");
  label.textContent = labelText;
  const input = type === "checkbox" ? document.createElement("input") : document.createElement("input");
  input.type = type;
  if (type === "checkbox") input.checked = Boolean(value);
  else input.value = value ?? "";
  if (key) input.dataset.key = key;
  label.appendChild(input);
  wrap.appendChild(label);
  return { wrap, input };
}
function renderNetworks() {
  const root = $("networkList");
  root.replaceChildren();
  networkRows.forEach((row) => {
    const card = document.createElement("article");
    card.className = "network-card";
    const heading = document.createElement("h3");
    heading.textContent = row.nome_exibicao + " · " + row.rede;
    card.appendChild(heading);
    if (String(row.rede || "").toLowerCase() === "lomadee") {
      const channel = document.createElement("p");
      channel.className = "muted small";
      channel.textContent = "Canal: 691634bf-c8ec-4f3c-9c5b-4a8029d59603";
      card.appendChild(channel);
    }
    const active = makeField("Ativa", row.ativo, "checkbox", "ativo");
    const priority = makeField("Prioridade", row.prioridade, "number", "prioridade");
    const affiliate = makeField("Affiliate ID / identificador", row.affiliate_id, "text", "affiliate_id");
    const subid = makeField("Sub-ID padrão", row.sub_id_padrao, "text", "sub_id_padrao");
    const logo = makeField("Logo HTTPS", row.logo_url, "url", "logo_url");
    [active, priority, affiliate, subid, logo].forEach((field) => card.appendChild(field.wrap));
    const save = document.createElement("button");
    save.type = "button";
    save.className = "btn secondary";
    save.textContent = "Salvar configuração";
    save.addEventListener("click", async () => {
      try {
        await refreshSession();
        const payload = {};
        card.querySelectorAll("[data-key]").forEach((input) => {
          const key = input.dataset.key;
          payload[key] = input.type === "checkbox" ? input.checked : input.type === "number" ? Number(input.value) : input.value.trim() || null;
        });
        if (payload.logo_url && !escapeUrl(payload.logo_url, true)) throw new Error("O logo precisa ser uma URL HTTPS válida.");
        const { error } = await supabase.from("config_redes").update(payload).eq("id", row.id);
        if (error) throw error;
        status("appStatus", "Configuração de " + row.nome_exibicao + " salva.", "success");
        await loadNetworks();
      } catch (error) { status("appStatus", error.message || "Falha ao salvar a rede.", "error"); }
    });
    card.appendChild(save);
    root.appendChild(card);
  });
}
async function loadClickMetrics() {
  await refreshSession();
  const { count, error } = await supabase.from("cliques_log").select("id", { count: "exact", head: true });
  if (error) {
    $("clickCount").textContent = "Cliques registrados: indisponível";
    return;
  }
  $("clickCount").textContent = "Cliques registrados: " + Number(count || 0).toLocaleString("pt-BR");
}
function normalizarNomeAnunciante(valor) {
  return String(valor || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
async function loadLomadeeAdvertisers({ refresh = false } = {}) {
  const root = $("lomadeeAdvertisersList");
  const info = $("lomadeeAdvertisersStatus");
  if (!root || !info) return;
  try {
    const activeSession = await refreshSession();
    info.textContent = refresh ? "Atualizando anunciantes na Lomadee..." : "Carregando lista salva no Supabase...";
    const response = await fetch("/api/lomadee-advertisers" + (refresh ? "?refresh=true" : ""), {
      headers: { Authorization: "Bearer " + activeSession.access_token }, cache: "no-store"
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || "Falha ao carregar anunciantes Lomadee.");
    const rows = Array.isArray(result.advertisers) ? result.advertisers : [];
    const groups = new Map();
    rows.forEach(row => {
      const key = normalizarNomeAnunciante(row.nome || row.dominio || row.organization_id);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    });
    root.replaceChildren();
    info.textContent = rows.length + " ID(s) em " + groups.size + " loja(s)." + (result.sync_error ? " Atualização externa falhou; exibindo dados salvos." : "");
    if (!groups.size) {
      const empty = document.createElement("p"); empty.className = "muted";
      empty.textContent = "Nenhum anunciante Lomadee salvo. Clique em Atualizar anunciantes para sincronizar a lista externa.";
      root.appendChild(empty); return;
    }
    for (const groupRows of groups.values()) {
      const first = groupRows[0];
      const card = document.createElement("article"); card.className = "network-card";
      const label = document.createElement("label"); label.className = "check";
      const input = document.createElement("input"); input.type = "checkbox";
      const activeCount = groupRows.filter(row => row.ativo === true).length;
      input.checked = activeCount === groupRows.length;
      input.indeterminate = activeCount > 0 && activeCount < groupRows.length;
      const domains = [...new Set(groupRows.map(row => String(row.dominio || "").trim()).filter(Boolean))];
      const domain = domains[0] || "";
      const aliases = { "mibrasil.com.br": "Xiaomi", "xiaomi.com": "Xiaomi", "xiaomi.com.br": "Xiaomi" };
      const alias = aliases[domain.toLowerCase()] || (domain ? domain.split(".")[0].replace(/[-_]+/g, " ").replace(/\b\w/g, letter => letter.toUpperCase()) : "");
      const name = document.createElement("strong");
      const legalName = first.nome || "Loja Lomadee";
      name.textContent = alias && normalizarNomeAnunciante(alias) !== normalizarNomeAnunciante(legalName)
        ? alias + " · " + legalName : legalName;
      if (domain) {
        const logo = document.createElement("img");
        logo.src = "https://www.google.com/s2/favicons?domain=" + encodeURIComponent(domain) + "&sz=64";
        logo.alt = ""; logo.loading = "lazy"; logo.referrerPolicy = "no-referrer";
        logo.style.cssText = "width:28px;height:28px;object-fit:contain;border-radius:6px;margin-right:8px";
        logo.onerror = () => { logo.hidden = true; };
        label.append(input, logo, name);
      } else label.append(input, name);
      const meta = document.createElement("p"); meta.className = "muted small";
      meta.textContent = domains.length ? domains.join(" · ") : "IDs: " + groupRows.map(row => row.organization_id).join(", ");
      input.addEventListener("change", async () => {
        const nextActive = input.checked; input.disabled = true;
        try {
          const current = await refreshSession();
          for (const row of groupRows) {
            const saved = await fetch("/api/lomadee-advertisers", {
              method: "POST",
              headers: { Authorization: "Bearer " + current.access_token, "Content-Type": "application/json" },
              body: JSON.stringify({ organization_id: row.organization_id, nome: row.nome || legalName, dominio: row.dominio || "", ativo: nextActive, modo_nicho: row.modo_nicho || "filtrar_nicho" }),
              cache: "no-store"
            });
            const payload = await saved.json();
            if (!saved.ok || !payload.ok) throw new Error(payload.error || "Falha ao salvar permissão de " + row.organization_id + ".");
          }
          await loadLomadeeAdvertisers();
        } catch (error) {
          info.textContent = error.message || "Falha ao salvar anunciante Lomadee.";
          await loadLomadeeAdvertisers();
        } finally { input.disabled = false; }
      });
      label.appendChild(document.createTextNode(" "));
      card.append(label, meta);
      const nicheLabel = document.createElement("label"); nicheLabel.className = "field";
      nicheLabel.textContent = "Coleta automática desta loja";
      const nicheSelect = document.createElement("select");
      nicheSelect.innerHTML = '<option value="filtrar_nicho">Filtrar pelo nicho</option><option value="importar_tudo">Importar tudo desta loja</option>';
      nicheSelect.value = first.modo_nicho === "importar_tudo" ? "importar_tudo" : "filtrar_nicho";
      nicheSelect.addEventListener("change", async () => {
        nicheSelect.disabled = true;
        try {
          const current = await refreshSession();
          for (const row of groupRows) {
            const saved = await fetch("/api/lomadee-advertisers", {
              method: "POST",
              headers: { Authorization: "Bearer " + current.access_token, "Content-Type": "application/json" },
              body: JSON.stringify({
                organization_id: row.organization_id, nome: row.nome || legalName,
                dominio: row.dominio || "", ativo: row.ativo === true, modo_nicho: nicheSelect.value
              }), cache: "no-store"
            });
            const payload = await saved.json();
            if (!saved.ok || !payload.ok) throw new Error(payload.error || "Falha ao salvar filtro da loja.");
          }
          info.textContent = "Modo de coleta salvo para " + legalName + ".";
        } catch (error) {
          info.textContent = error.message || "Falha ao salvar modo de coleta.";
          await loadLomadeeAdvertisers();
        } finally { nicheSelect.disabled = false; }
      });
      nicheLabel.appendChild(nicheSelect); card.appendChild(nicheLabel);
      root.appendChild(card);
    }
    if (result.sync_error) info.title = result.sync_error;
  } catch (error) {
    info.textContent = error.message || "Não foi possível carregar anunciantes Lomadee.";
    if (!root.childElementCount) {
      const notice = document.createElement("p");
      notice.className = "muted";
      notice.textContent = info.textContent;
      root.appendChild(notice);
    }
  }
}
async function loadAwinAdvertisers() {
  const root = $("awinAdvertisersList");
  const info = $("awinAdvertisersStatus");
  if (!root || !info) return;
  root.replaceChildren();
  info.textContent = "Consultando programas joined da Awin...";
  try {
    const activeSession = await refreshSession();
    const response = await fetch("/api/awin-advertisers", {
      headers: { Authorization: "Bearer " + activeSession.access_token }, cache: "no-store"
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || "Falha ao sincronizar anunciantes Awin.");
    const rows = Array.isArray(result.advertisers) ? result.advertisers : [];
    info.textContent = rows.length + " anunciante(s) aprovados · sincronizado agora.";
    if (!rows.length) {
      const empty = document.createElement("p"); empty.className = "muted";
      empty.textContent = "A API Awin não retornou programas joined para o Publisher 750521.";
      root.appendChild(empty); return;
    }
    rows.forEach((row) => {
      const card = document.createElement("article"); card.className = "network-card";
      const name = document.createElement("strong"); name.textContent = row.name || row.nome || ("Anunciante " + row.advertiser_id);
      const domain = document.createElement("p"); domain.className = "muted small";
      const domains = Array.isArray(row.validDomains) ? row.validDomains.map((item) => item.domain || item).filter(Boolean) : [];
      domain.textContent = row.displayUrl || row.display_url || domains.join(" · ") || ("Advertiser ID: " + row.advertiser_id);
      const id = document.createElement("p"); id.className = "muted small"; id.textContent = "awinmid: " + row.advertiser_id;
      const nicheLabel = document.createElement("label"); nicheLabel.className = "field";
      nicheLabel.textContent = "Coleta automática desta loja";
      const nicheSelect = document.createElement("select");
      nicheSelect.innerHTML = '<option value="filtrar_nicho">Filtrar pelo nicho</option><option value="importar_tudo">Importar tudo desta loja</option>';
      nicheSelect.value = row.modo_nicho === "importar_tudo" ? "importar_tudo" : "filtrar_nicho";
      nicheSelect.addEventListener("change", async () => {
        nicheSelect.disabled = true;
        try {
          const current = await refreshSession();
          const saved = await fetch("/api/awin-advertisers", {
            method: "POST",
            headers: { Authorization: "Bearer " + current.access_token, "Content-Type": "application/json" },
            body: JSON.stringify({ advertiser_id: row.advertiser_id, modo_nicho: nicheSelect.value }),
            cache: "no-store"
          });
          const payload = await saved.json();
          if (!saved.ok || !payload.ok) throw new Error(payload.error || "Falha ao salvar modo de coleta Awin.");
          info.textContent = "Modo de coleta salvo para " + (row.name || row.nome || row.advertiser_id) + ".";
        } catch (error) {
          info.textContent = error.message || "Falha ao salvar modo de coleta Awin.";
          await loadAwinAdvertisers();
        } finally { nicheSelect.disabled = false; }
      });
      nicheLabel.appendChild(nicheSelect);
      card.append(name, domain, id, nicheLabel); root.appendChild(card);
    });
  } catch (error) {
    info.textContent = error.message || "Não foi possível consultar anunciantes Awin.";
    const notice = document.createElement("p"); notice.className = "muted"; notice.textContent = info.textContent;
    root.appendChild(notice);
  }
}
async function loadTelegramNicheFilter() {
  const info = $("telegramNicheFilterStatus");
  if (!info) return;
  const activeSession = await refreshSession();
  const response = await fetch("/api/telegram-niche-filter", {
    headers: { Authorization: "Bearer " + activeSession.access_token }, cache: "no-store"
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || "Falha ao carregar filtro de nicho.");
  $("telegramNicheFilterEnabled").checked = result.ativo === true;
  $("telegramNicheAllowedKeywords").value = (result.palavras_permitidas || []).join(", ");
  $("telegramNicheBlockedKeywords").value = (result.palavras_bloqueadas || []).join(", ");
  info.textContent = "Configuração carregada. O filtro vale somente para coleta automática do Telegram.";
}
async function saveTelegramNicheFilter() {
  const activeSession = await refreshSession();
  const parseWords = value => String(value || "").split(/[,;\n]+/).map(item => item.trim()).filter(Boolean);
  const response = await fetch("/api/telegram-niche-filter", {
    method: "POST",
    headers: { Authorization: "Bearer " + activeSession.access_token, "Content-Type": "application/json" },
    body: JSON.stringify({
      ativo: $("telegramNicheFilterEnabled").checked,
      palavras_permitidas: parseWords($("telegramNicheAllowedKeywords").value),
      palavras_bloqueadas: parseWords($("telegramNicheBlockedKeywords").value)
    }), cache: "no-store"
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || "Falha ao salvar filtro de nicho.");
  $("telegramNicheFilterStatus").textContent = "Filtro de nicho salvo. A importação manual continua sem restrições.";
}
async function generateQuickAffiliateLink() {
  const button = $("generateQuickAffiliateButton");
  const info = $("quickAffiliateStatus");
  const url = String($("quickAffiliateUrl").value || "").trim();
  if (!url) throw new Error("Cole a URL de destino.");
  const activeSession = await refreshSession();
  button.disabled = true;
  info.textContent = "Identificando rede, validando anunciante e gerando rastreamento no servidor...";
  try {
    const response = await fetch("/api/quick-affiliate-link", {
      method: "POST",
      headers: { Authorization: "Bearer " + activeSession.access_token, "Content-Type": "application/json" },
      body: JSON.stringify({
        url,
        titulo: $("quickAffiliateTitle").value.trim(),
        preco_atual: $("quickAffiliatePrice").value,
        imagem_url: $("quickAffiliateImage").value.trim()
      }), cache: "no-store"
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || "Não foi possível gerar o link afiliado.");
    fillEditor({
      titulo: result.titulo || result.anunciante,
      anunciante: result.anunciante,
      rede: result.rede,
      marca: result.marca || inferirMarca(result.titulo, result.anunciante),
      preco_atual: Number(result.preco_atual) > 0 ? result.preco_atual : "",
      imagem_url: result.imagem_url || "",
      imagem_origem: result.imagem_url ? "link_colado" : "logo_anunciante",
      url_original: result.url_original,
      url_afiliado: result.url_afiliado
    });
    importedAffiliate = {
      sourceUrl: result.url_afiliado, originalUrl: result.url_original,
      affiliateUrl: result.url_afiliado, rede: result.rede
    };
    $("destinationUrl").value = result.url_afiliado;
    $("imageUrl").value = result.imagem_url || "";
    $("currentPrice").value = Number(result.preco_atual) > 0 ? result.preco_atual : "";
    $("offerBrand").value = result.marca || inferirMarca(result.titulo, result.anunciante) || "";
    $("quickAffiliateStatus").textContent = "Link " + result.rede.toUpperCase() + " preparado. Revise os dados e clique em Aprovar e Publicar para criar a prévia curta oi.deab.com.br/p.";
    $("quickAffiliateUrl").value = "";
    $("quickAffiliateTitle").value = "";
    $("quickAffiliatePrice").value = "";
    $("quickAffiliateImage").value = "";
    updateImagePreview();
  } finally { button.disabled = false; }
}

async function importLomadeeCampaigns() {
  const button = $("importLomadeeCampaignsButton"), info = $("lomadeeCampaignsStatus");
  const originalLabel = button.textContent; button.disabled = true; button.textContent = "Consultando Lomadee...";
  info.textContent = "Carregando anunciantes ativos..."; info.dataset.state = "info";
  try {
    const activeSession = await refreshSession();
    const totals = { stores: 0, found: 0, imported: 0, existing: 0, all: null };
    const size = 4; let offset = 0, batch = 0;
    while (totals.all === null || offset < totals.all) {
      batch++;
      const response = await fetch("/api/lomadee-campaigns?offset=" + offset + "&limit=" + size, {
        method: "POST", headers: { Authorization: "Bearer " + activeSession.access_token, "Content-Type": "application/json" },
        body: JSON.stringify({ offset, limit: size }), cache: "no-store"
      });
      const type = String(response.headers.get("content-type") || "").toLowerCase();
      if (!/application\/(?:[a-z0-9.+-]+\+)?json\b/i.test(type)) {
        const body = (await response.text()).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
        throw new Error("A rota Lomadee não retornou JSON. " + body);
      }
      const result = await response.json();
      if (!response.ok || !result?.ok) throw new Error(result?.error || "Falha no lote " + batch + " (HTTP " + response.status + ").");
      totals.all = Number(result.totalAdvertisers ?? result.advertisers ?? 0);
      totals.stores += Number(result.advertisersConsulted ?? result.advertisers ?? 0);
      totals.found += Number(result.found ?? result.total ?? 0);
      totals.imported += Number(result.imported || 0); totals.existing += Number(result.existing || 0);
      info.textContent = "Consultando lote " + batch + "/" + Math.ceil(totals.all / size) + " (lojas " + (offset + 1) + "–" + Math.min(offset + size, totals.all) + " de " + totals.all + "): "
        + totals.stores + " consultadas, " + totals.found + " campanhas/cupons encontrados, " + totals.imported + " novos itens na fila..."
        + (result.message ? " — " + result.message : "");
      offset += size;
      if (!result.advertisersConsulted || offset >= totals.all) break;
    }
    info.textContent = "Lomadee concluída: " + totals.stores + " lojas consultadas, " + totals.found + " campanhas/cupons encontrados e "
      + totals.imported + " novos itens adicionados na Fila de Aprovação" + (totals.existing ? " (" + totals.existing + " já existentes)." : ".");
    info.dataset.state = totals.imported ? "success" : "info";
    try { await loadQueue(); } catch (error) { info.textContent += " Falha ao atualizar fila: " + (error.message || error); }
  } catch (error) { info.textContent = error?.message || "Falha ao consultar campanhas e cupons Lomadee."; info.dataset.state = "error"; }
  finally { button.disabled = false; button.textContent = originalLabel; }
}

async function importProductByUrl() {
  const input = $("productImportUrl");
  const info = $("productImportStatus");
  const rawUrl = String(input.value || "").trim();
  const url = escapeUrl(/^https?:\/\//i.test(rawUrl) ? rawUrl : "https://" + rawUrl, true);
  if (!url) throw new Error("Cole uma URL HTTPS direta de uma loja aprovada.");
  const activeSession = await refreshSession();
  info.textContent = "Validando anunciante e extraindo dados da página...";
  const response = await fetch("/api/import-product-url", {
    method: "POST",
    headers: { Authorization: "Bearer " + activeSession.access_token, "Content-Type": "application/json" },
    body: JSON.stringify({ url }), cache: "no-store"
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || "Não foi possível importar esta URL.");
  fillEditor({
    titulo: result.titulo || result.anunciante,
    anunciante: result.anunciante,
    rede: result.rede,
    marca: result.marca || inferirMarca(result.titulo, result.anunciante),
    preco_atual: Number(result.preco_atual) > 0 ? result.preco_atual : "",
    imagem_url: result.imagem_url || "",
    imagem_origem: result.imagem_url ? "link_colado" : "logo_anunciante",
    url_original: result.url_original,
    url_afiliado: result.url_afiliado
  });
  $("destinationUrl").value = result.url_original;
  $("imageUrl").value = result.imagem_url || "";
  $("currentPrice").value = Number(result.preco_atual) > 0 ? result.preco_atual : "";
  $("offerBrand").value = result.marca || inferirMarca(result.titulo, result.anunciante) || "";
  importedAffiliate = { sourceUrl: result.url_original, rede: result.rede, affiliateUrl: result.url_afiliado };
  input.value = "";
  info.textContent = "Dados extraídos. Revise título, marca, preço e imagem antes de salvar ou publicar.";
  updateImagePreview();
  setTab("editor");
}
function validateStoreLogoUrl(value) {
  const raw = String(value || "").trim();
  if (!raw || /^data:/i.test(raw)) throw new Error("Cole uma URL HTTPS direta. Base64/data: não é aceito.");
  let url;
  try { url = new URL(raw); } catch { throw new Error("URL inválida. Use o link direto do arquivo de imagem."); }
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("A imagem precisa usar HTTPS.");
  if ((url.hostname === "google.com" || url.hostname.endsWith(".google.com")) && /\/imgres/i.test(url.pathname)) {
    throw new Error("Links de busca do Google Imagens não são aceitos. Use o link direto da imagem.");
  }
  if (/\.(?:svg|ico|avif|gif)(?:$|[?#])/i.test(url.href)) throw new Error("Formato não aceito. Use PNG, JPG/JPEG ou WebP.");
  return url.toString();
}
function validateStoreLogoFile(file) {
  if (!file) return;
  const allowed = new Map([["png","image/png"],["jpg","image/jpeg"],["jpeg","image/jpeg"],["webp","image/webp"]]);
  const extension = String(file.name || "").toLowerCase().split(".").pop();
  if (!allowed.has(extension) || file.type !== allowed.get(extension)) {
    throw new Error("Formato inválido. Envie PNG, JPG/JPEG ou WebP; SVG, ICO, AVIF e GIF não são aceitos.");
  }
  if (!file.size || file.size > 500 * 1024) throw new Error("O arquivo deve ter no máximo 500 KB.");
}
function previewStoreLogo() {
  const file = $("storeLogoFile").files?.[0];
  const rawUrl = $("storeLogoUrl").value.trim();
  const wrap = $("storeLogoPreviewWrap");
  const image = $("storeLogoPreview");
  const info = $("storeLogoPreviewStatus");
  if (storeLogoObjectUrl) URL.revokeObjectURL(storeLogoObjectUrl);
  storeLogoObjectUrl = "";
  let source = "";
  try {
    if (file) {
      validateStoreLogoFile(file);
      storeLogoObjectUrl = URL.createObjectURL(file);
      source = storeLogoObjectUrl;
      info.textContent = "Arquivo selecionado. Confira a prévia antes de salvar.";
    } else if (rawUrl) {
      source = validateStoreLogoUrl(rawUrl);
      info.textContent = "Carregando prévia do link...";
    }
  } catch (error) {
    wrap.classList.remove("hidden");
    image.removeAttribute("src");
    info.textContent = error.message;
    return;
  }
  if (!source) { wrap.classList.add("hidden"); image.removeAttribute("src"); return; }
  wrap.classList.remove("hidden");
  image.onload = () => { info.textContent = "Prévia carregada. A imagem poderá ser salva."; };
  image.onerror = () => { info.textContent = "Não foi possível carregar a prévia (link pode bloquear hotlink ou não ser imagem direta)."; };
  image.src = source;
}
async function storeLogoRequest(method = "GET", body = null, isForm = false) {
  await refreshSession();
  const headers = { Authorization: "Bearer " + session.access_token };
  if (!isForm && body) headers["Content-Type"] = "application/json";
  const response = await fetch("/api/store-logos", {
    method, headers, body: isForm ? body : body ? JSON.stringify(body) : undefined, cache: "no-store"
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) throw new Error(result.error || "Falha ao consultar logos das lojas.");
  return result;
}
function renderStoreLogos(stores = []) {
  const root = $("storeLogosList");
  root.replaceChildren();
  if (!stores.length) {
    const empty = document.createElement("p");
    empty.className = "muted small";
    empty.textContent = "Nenhuma loja encontrada nas ofertas atuais.";
    root.appendChild(empty);
    return;
  }
  stores.forEach(store => {
    const item = document.createElement("div");
    item.className = "store-logo-item" + (Number(store.needs_logo_count) > 0 ? " needs-logo" : "");
    const meta = document.createElement("div");
    meta.className = "store-logo-meta";
    const name = document.createElement("strong");
    name.textContent = store.nome_amigavel || store.anunciante_nome || "Loja";
    const detail = document.createElement("div");
    detail.className = "muted small";
    detail.textContent = (store.anunciante_nome || "") + " · " + Number(store.needs_logo_count || 0) + " item(ns) sem logo adequado";
    meta.append(name, detail);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn ghost fit";
    button.textContent = store.has_logo ? "Editar" : "Preencher";
    button.addEventListener("click", () => {
      $("storeLogoAdvertiser").value = store.anunciante_nome || "";
      $("storeLogoFriendlyName").value = store.nome_amigavel || "";
      $("storeLogoUrl").value = store.logo_url || "";
      $("storeLogoFile").value = "";
      previewStoreLogo();
      $("storeLogoAdvertiser").focus();
    });
    item.append(meta, button);
    root.appendChild(item);
  });
}
async function loadStoreLogos() {
  const result = await storeLogoRequest("GET");
  renderStoreLogos(result.stores || []);
  if (!result.table_available) {
    $("storeLogosStatus").textContent = "Tabela afiliados.lojas_logos ausente. Crie-a com o SQL informado para habilitar o salvamento.";
    $("storeLogosStatus").className = "muted small";
  } else {
    $("storeLogosStatus").textContent = "Lista atualizada.";
    $("storeLogosStatus").className = "muted small";
  }
}
async function saveStoreLogo() {
  const advertiser = $("storeLogoAdvertiser").value.trim();
  const friendlyName = $("storeLogoFriendlyName").value.trim();
  const file = $("storeLogoFile").files?.[0];
  const rawUrl = $("storeLogoUrl").value.trim();
  if (!advertiser) throw new Error("Informe o anunciante/loja.");
  if (file) validateStoreLogoFile(file);
  else validateStoreLogoUrl(rawUrl);
  const button = $("saveStoreLogoButton");
  button.disabled = true;
  button.textContent = "Salvando...";
  try {
    let result;
    if (file) {
      const form = new FormData();
      form.append("anunciante", advertiser);
      form.append("nome_amigavel", friendlyName);
      form.append("aplicar", String($("storeLogoApply").checked));
      form.append("arquivo", file, file.name);
      result = await storeLogoRequest("POST", form, true);
    } else {
      result = await storeLogoRequest("POST", {
        anunciante: advertiser, nome_amigavel: friendlyName, logo_url: rawUrl,
        aplicar: $("storeLogoApply").checked
      });
    }
    const applied = result.aplicada || {};
    $("storeLogosStatus").textContent = "Logo salvo. Aplicado em " +
      Number(applied.fila || 0) + " rascunho(s), " + Number(applied.ofertas || 0) +
      " oferta(s) e " + Number(applied.curadas || 0) + " curada(s).";
    $("storeLogoFile").value = "";
    $("storeLogoUrl").value = "";
    if (storeLogoObjectUrl) URL.revokeObjectURL(storeLogoObjectUrl);
    storeLogoObjectUrl = "";
    $("storeLogoPreviewWrap").classList.add("hidden");
    await loadStoreLogos();
  } finally {
    button.disabled = false;
    button.textContent = "Salvar logo da loja";
  }
}
async function loadAdminData() {
  await refreshSession();
  $("loginView").classList.add("hidden");
  $("adminView").classList.remove("hidden");
  $("userLabel").textContent = session.user?.email || "Sessão autenticada";
  await Promise.all([loadQueue(), loadPublishedOffers(), loadNetworks(), loadClickMetrics(), loadTelegramChannels(), loadLomadeeAdvertisers(), loadAwinAdvertisers(), loadTelegramNicheFilter(), loadStoreLogos()]);
  status("appStatus", "Painel conectado ao schema afiliados.", "success");
}
async function parseMessages() {
  await refreshSession();
  parsedRows = parseTelegramMessages($("telegramRaw").value, {
    magaluAffiliateId: networkConfig("magalu").affiliate_id || ""
  }).map((row) => {
    const url = String(row.url_afiliado || row.url_original || "");
    let officialMlAffiliate = false;
    try {
      const parsedUrl = new URL(url);
      const host = parsedUrl.hostname.toLowerCase();
      officialMlAffiliate = host === "meli.la" || host.endsWith(".meli.la")
        || (parsedUrl.pathname.includes("/social/deabertolani")
          && parsedUrl.searchParams.get("matt_tool") === "13296915"
          && parsedUrl.searchParams.has("ref"));
    } catch { /* URL inválida será rejeitada na etapa de conversão */ }
    if (row.rede === "mercadolivre" && url && !officialMlAffiliate) {
      return { ...row, tag_ml_badge: "Tag ML aplicada ao enviar (opcional: substituir por meli.la com ref=)" };
    }
    if (row.rede === "lomadee" && url) {
      return { ...row, link_warning: "O link será encurtado pela API Lomadee ao enviar à fila." };
    }
    return row;
  });
  const root = $("parsedDrafts");
  root.replaceChildren();
  $("parseCount").textContent = parsedRows.length + " rascunho(s) detectado(s)";
  parsedRows.forEach((row, index) => {
    const card = document.createElement("article");
    card.className = "draft";
    const title = document.createElement("h3");
    title.textContent = (index + 1) + ". " + row.titulo;
    const meta = document.createElement("p");
    meta.textContent = [row.rede, row.anunciante, row.tipo, row.cupom ? "Cupom: " + row.cupom : ""].filter(Boolean).join(" · ");
    const price = document.createElement("p");
    price.textContent = row.preco_atual > 0 ? "De " + (row.preco_original ?? "—") + " · Por " + row.preco_atual : "Preço não informado";
    card.append(title, meta, price);
    if (row.tag_ml_badge) { const badge = document.createElement("span"); badge.className = "tag"; badge.textContent = row.tag_ml_badge; card.appendChild(badge); }
    if (row.link_warning) { const warning = document.createElement("p"); warning.className = "muted small"; warning.textContent = row.link_warning; card.appendChild(warning); }
    const edit = document.createElement("button");
    edit.type = "button"; edit.className = "btn ghost"; edit.textContent = "Revisar este rascunho";
    edit.addEventListener("click", () => { fillEditor(row); currentQueueRow = null; $("queueId").value = ""; setTab("editor"); });
    card.appendChild(edit); root.appendChild(card);
  });
  $("saveParsedButton").classList.toggle("hidden", !parsedRows.length);
  if (!parsedRows.length) status("appStatus", "Nenhuma oferta reconhecida. Verifique se a mensagem contém rede, preço, cupom ou link.", "error");
}
async function enrichParsedDraft(row) {
  if (escapeUrl(row.imagem_url, true)) return row;
  try {
    const activeSession = await refreshSession();
    const response = await fetch("/api/enrich-offer-image", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + activeSession.access_token },
      body: JSON.stringify({ url: row.url_afiliado || row.url_original || "", rede: row.rede }),
      cache: "no-store"
    });
    const result = await response.json();
    if (response.ok && result.ok && escapeUrl(result.imagem_url, true)) {
      return { ...row, imagem_url: result.imagem_url, imagem_origem: result.origem || "pagina_oferta" };
    }
  } catch { /* aplica fallback local quando o endpoint não estiver disponível */ }
  const logo = escapeUrl(networkConfig(row.rede).logo_url, true);
  return {
    ...row,
    imagem_url: logo || FALLBACK_IMAGE,
    imagem_origem: logo ? "logo_anunciante" : "logo_deab"
  };
}

async function saveParsedRows() {
  await refreshSession();
  if (!parsedRows.length) return;
  const activeSession = await refreshSession();
  const response = await fetch("/api/telegram-post", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + activeSession.access_token },
    body: JSON.stringify({ mensagem: $("telegramRaw").value }),
    cache: "no-store"
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || "Falha ao salvar as ofertas do Telegram.");
  status("appStatus", result.rascunhos + " oferta(s) inserida(s), atualizada(s) ou renovada(s) por 48 horas.", "success");
  parsedRows = [];
  $("parsedDrafts").replaceChildren();
  $("saveParsedButton").classList.add("hidden");
  $("parseCount").textContent = "";
  await Promise.all([loadQueue(), loadPublishedOffers()]);
}

async function uploadImage() {
  await refreshSession();
  const file = $("imageFile").files?.[0];
  if (!file) return "";
  const allowed = ["image/png", "image/jpeg", "image/webp"];
  if (!allowed.includes(file.type)) throw new Error("Formato inválido. Use PNG, JPG ou WEBP.");
  if (file.size > 500 * 1024) throw new Error("A imagem ultrapassa o limite de 500 KB.");
  const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
  const path = session.user.id + "/" + Date.now() + "-" + Math.random().toString(36).slice(2, 9) + "." + extension;
  const { error } = await supabase.storage.from("ofertas-imagens").upload(path, file, {
    cacheControl: "31536000", upsert: false, contentType: file.type
  });
  if (error) throw error;
  const { data } = supabase.storage.from("ofertas-imagens").getPublicUrl(path);
  uploadedImageUrl = data.publicUrl;
  $("imageFile").value = "";
  $("imageUrl").value = "";
  updateImagePreview();
  return uploadedImageUrl;
}
async function collectEditorPayload() {
  const url = escapeUrl($("destinationUrl").value);
  if (!url) throw new Error("Informe uma URL de destino HTTP ou HTTPS válida.");
  const rawImageUrl = $("imageUrl").value.trim();
  let imageUrl = escapeUrl(rawImageUrl, true);
  if (rawImageUrl && !imageUrl) throw new Error("A imagem manual precisa ser uma URL HTTPS válida.");
  let imageType = imageUrl ? "manual_url" : "promocao";
  if ($("imageFile").files?.length) {
    imageUrl = await uploadImage();
    imageType = "manual_upload";
  } else if (uploadedImageUrl && !imageUrl) {
    imageUrl = uploadedImageUrl;
    imageType = "manual_upload";
  } else if (!imageUrl) {
    const queueImage = currentQueueRow?.imagem_url === "/assets/img/capa-magalu-vitrine.svg" ? currentQueueRow.imagem_url : escapeUrl(currentQueueRow?.imagem_url, true);
    const logo = escapeUrl(networkConfig($("offerNetwork").value).logo_url, true);
    imageUrl = queueImage || logo || FALLBACK_IMAGE;
    imageType = queueImage ? "promocao" : logo ? "logo_anunciante" : "logo_deab";
  }
  const network = $("offerNetwork").value;
  const originalUrl = importedAffiliate?.sourceUrl === url && importedAffiliate?.rede === network
    ? (importedAffiliate.originalUrl || url) : url;
  const activeSession = await refreshSession();
  let linkResult;
  if (importedAffiliate && importedAffiliate.sourceUrl === url && importedAffiliate.rede === network) {
    linkResult = { ok: true, url: importedAffiliate.affiliateUrl };
  } else {
    importedAffiliate = null;
    const linkResponse = await fetch("/api/affiliate-link", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + activeSession.access_token },
      body: JSON.stringify({ url, rede: network, channelId: "691634bf-c8ec-4f3c-9c5b-4a8029d59603" }),
      cache: "no-store"
    });
    linkResult = await linkResponse.json();
    if (!linkResponse.ok || !linkResult.ok) throw new Error(linkResult.error || "Não foi possível converter o link afiliado.");
  }
  if (network === "mercadolivre" && linkResult.rede !== "awin") {
    const mlResponse = await fetch("/api/mercadolivre-link", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + activeSession.access_token },
      body: JSON.stringify({ url }),
      cache: "no-store"
    });
    linkResult = await mlResponse.json();
    if (!mlResponse.ok || !linkResult.ok) throw new Error(linkResult.error || "Não foi possível resolver o link Mercado Livre.");
  }
  const affiliateUrl = linkResult.url || url;
  const linkWarning = linkResult.warning || "";
  const mlBadge = linkResult.badge || "";
  const store = $("offerStore").value.trim();
  const title = $("offerTitle").value.trim();
  if (!title || !store) throw new Error("Título e loja são obrigatórios.");
  const brand = $("offerBrand").value.trim() || inferirMarca(title, store) || ""; 
  if (brand && !$("offerBrand").value.trim()) $("offerBrand").value = brand;
  const rawPrice = numberOrNull($("originalPrice").value);
  const currentPrice = numberOrNull($("currentPrice").value);
  const preservePublishedImageType = currentPublishedRow?._published && !rawImageUrl && !uploadedImageUrl && !$("imageFile").files?.length;
  return {
    origem: currentQueueRow?.origem || "manual",
    rede: network,
    anunciante: store,
    codigo_externo: $("externalCode").value.trim() || null,
    titulo: title,
    marca: brand || null,
    descricao: $("offerDescription").value.trim() || null,
    categoria: $("offerCategory").value.trim() || currentQueueRow?.categoria || null,
    cupom: $("coupon").value.trim() || null,
    preco_original: rawPrice,
    preco_atual: currentPrice,
    validade_ate: $("validUntil").value || null,
    url_original: originalUrl,
    url_afiliado: affiliateUrl,
    badge: $("offerType").value === "promocao_geral"
      ? (currentQueueRow?.badge === "Vitrine Magalu" ? "Vitrine Magalu" : "Vitrine promocional")
      : (!(Number(currentPrice) > 0) ? "Produto individual"
        : (["Vitrine promocional", "Vitrine Magalu", "Produto individual"].includes(currentQueueRow?.badge) ? (mlBadge || linkWarning || null) : (mlBadge || linkWarning || currentQueueRow?.badge || null))),
    imagem_url: imageUrl,
    imagem_origem: preservePublishedImageType ? currentPublishedRow.imagem_origem
      : currentQueueRow?.badge === "Vitrine Magalu" && imageUrl === "/assets/img/capa-magalu-vitrine.svg" ? "capa_vitrine"
      : imageType === "manual_upload" ? "upload_admin" : imageType === "manual_url" ? "link_colado" : imageType === "promocao" ? "pagina_oferta" : imageType === "logo_anunciante" ? "logo_anunciante" : "logo_deab",
    enquadramento_imagem: window.DEABImageFit.isLogoImage(imageUrl, {
      ...(currentQueueRow || {}), imagem_tipo: imageType, logo_url: networkConfig(network).logo_url || currentQueueRow?.logo_url || ""
    }) || window.DEABImageFit.isTelegramPost({ imagem_url: imageUrl }) ? "contain" : ($("imageFit").value || "contain"),
    status: "pendente",
    texto_bruto: currentQueueRow?.texto_bruto || null,
    hash_dedup: currentQueueRow?.hash_dedup || [network, store, title, $("coupon").value.trim(), url].join("|"),
    origem_chave: currentQueueRow?.origem_chave || (currentQueueRow?.origem === "telegram_parser" && network === "magalu" && $("externalCode").value.trim()
      ? "magalu:prod:" + $("externalCode").value.trim().toLowerCase()
      : currentQueueRow?.origem_chave || null),
    expira_em: $("offerExpiresAt").value ? new Date($("offerExpiresAt").value).toISOString() : (currentQueueRow?.expira_em || new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString()),
    codigos_produto: currentQueueRow?.codigos_produto || null,
    cupons_adicionais: currentQueueRow?.cupons_adicionais || null
  };
}
async function savePublishedOffer() {
  await refreshSession();
  if (!currentPublishedRow?._published) throw new Error("Nenhuma oferta publicada selecionada.");
  const payload = await collectEditorPayload();
  const source = currentPublishedRow;
  const imageTypes = { upload_admin: "manual_upload", link_colado: "manual_url", telegram_post: "telegram_post", pagina_oferta: "promocao", logo_anunciante: "logo_anunciante", capa_vitrine: "capa_vitrine", logo_deab: "logo_deab" };
  const curatedPayload = {
    rede: payload.rede, anunciante: payload.anunciante, titulo: payload.titulo, marca: payload.marca || null, descricao: payload.descricao,
    categoria: payload.categoria, cupom: payload.cupom, preco_original: payload.preco_original,
    preco_atual: payload.preco_atual, validade_ate: payload.validade_ate, url_destino: payload.url_afiliado,
    imagem_url: payload.imagem_url, imagem_tipo: imageTypes[payload.imagem_origem] || "promocao",
    enquadramento_imagem: payload.enquadramento_imagem, fixar_topo: $("pinTop").checked,
    origem_chave: source.origem_chave || null, expira_em: payload.expira_em,
    badge: payload.badge || null, codigos_produto: source.codigos_produto || null,
    cupons_adicionais: source.cupons_adicionais || null, ordem_manual: source.ordem_manual || 100, ativo: $("offerActive").checked
  };
  const publicPayload = source._publicId ? {
    rede: payload.rede, anunciante: payload.anunciante,
    produto_id_externo: payload.codigo_externo || source._publicRow?.produto_id_externo || payload.origem_chave || "oferta-curada",
    titulo: payload.titulo, marca: payload.marca || null, categoria: payload.categoria, imagem_url: payload.imagem_url,
    preco_original: payload.preco_original, preco_atual: Number(payload.preco_atual) || 0,
    link_afiliado: payload.url_afiliado, sub_id: source._publicRow?.sub_id || "site_ofertas",
    ativo: $("offerActive").checked, atualizado_em: new Date().toISOString(), expira_em: payload.expira_em,
    origem_chave: source.origem_chave || null, badge: payload.badge || null,
    codigos_produto: source.codigos_produto || null
  } : null;
  const syncResult = await persistPublishedOffer(supabase, { curatedId: source.id, publicId: source._publicId || null, curatedPayload, publicPayload });
  const warnings = syncResult?.warnings || [];
  status("appStatus", warnings.length ? "Oferta salva na curadoria, mas requer atenção: " + warnings.join(" ") : "Oferta atualizada na curadoria e no catálogo público.", warnings.length ? "error" : "success");
  await loadPublishedOffers();
  setTab("queue");
}
async function saveEditorDraft() {
  if (currentPublishedRow?._published) return savePublishedOffer();
  return saveQueueRow();
}
async function saveQueueRow() {
  await refreshSession();
  const payload = await collectEditorPayload();
  payload.hash_dedup = await sha256Hex(payload.hash_dedup);
  const id = $("queueId").value;
  let result;
  if (id) result = await supabase.from("ofertas_fila").update(payload).eq("id", id).select("*").single();
  else result = await supabase.from("ofertas_fila").insert(payload).select("*").single();
  if (result.error) throw result.error;
  currentQueueRow = result.data;
  $("queueId").value = result.data.id;
  $("editorHint").textContent = "Rascunho salvo na fila.";
  await loadQueue();
  return result.data;
}
async function publicarRascunho(row, payloadOriginal = row) {
  await refreshSession();
  const payload = prepararRascunhoParaPublicacao(payloadOriginal);
  if (!payload.titulo || !payload.url_afiliado) throw new Error("O rascunho " + (row.id || "") + " precisa de título e URL de destino.");
  const codigo = await gerarCodigoPublico({
    rede: payload.rede, codigo_externo: payload.codigo_externo,
    titulo: payload.titulo, url_destino: payload.url_afiliado
  });
  let { data: existing, error: lookupError } = await supabase.from("ofertas_curadas")
    .select("id,codigo_publico").eq("fila_id", row.id).maybeSingle();
  if (lookupError) throw lookupError;
  if (!existing && payload.origem_chave) {
    const lookup = await supabase.from("ofertas_curadas").select("id,codigo_publico")
      .eq("origem_chave", payload.origem_chave).maybeSingle();
    if (lookup.error) throw lookup.error;
    existing = lookup.data;
  }
  const config = networkConfig(payload.rede);
  const imageTypes = {
    telegram_post: "telegram_post", upload_admin: "manual_upload", link_colado: "manual_url",
    pagina_oferta: "promocao", logo_anunciante: "logo_anunciante", capa_vitrine: "capa_vitrine", logo_deab: "logo_deab"
  };
  const curated = {
    fila_id: row.id,
    codigo_publico: existing?.codigo_publico || codigo,
    rede: payload.rede,
    anunciante: payload.anunciante,
    titulo: payload.titulo,
    marca: payload.marca || null,
    descricao: payload.descricao,
    categoria: payload.categoria || null,
    cupom: payload.cupom || null,
    preco_original: payload.preco_original,
    preco_atual: payload.preco_atual,
    validade_ate: payload.validade_ate || null,
    url_destino: payload.url_afiliado,
    imagem_url: payload.imagem_url || null,
    imagem_tipo: imageTypes[payload.imagem_origem] || "promocao",
    enquadramento_imagem: payload.enquadramento_imagem,
    fixar_topo: Boolean(payload.fixar_topo),
    origem_chave: payload.origem_chave,
    expira_em: payload.expira_em,
    badge: payload.badge || null,
    codigos_produto: payload.codigos_produto || null,
    cupons_adicionais: payload.cupons_adicionais || null,
    ordem_manual: Number(config.prioridade || 100),
    ativo: true
  };
  const write = existing?.id
    ? await supabase.from("ofertas_curadas").update(curated).eq("id", existing.id)
    : await supabase.from("ofertas_curadas").insert(curated);
  if (write.error) throw write.error;

  const activeSession = await refreshSession();
  const publicResponse = await fetch("/api/publish-telegram-offer", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + activeSession.access_token },
    body: JSON.stringify({ oferta: {
      rede: payload.rede,
      anunciante: payload.anunciante,
      codigo_externo: payload.codigo_externo,
      titulo: payload.titulo,
      marca: payload.marca || null,
      categoria: payload.categoria,
      imagem_url: payload.imagem_url,
      imagem_origem: payload.imagem_origem,
      preco_original: payload.preco_original,
      preco_atual: Number(payload.preco_atual) || 0,
      comissao_estimada: payload.comissao_estimada == null ? null : String(payload.comissao_estimada),
      url_afiliado: payload.url_afiliado,
      origem_chave: payload.origem_chave,
      expira_em: payload.expira_em,
      badge: payload.badge || null,
      codigos_produto: payload.codigos_produto || null
    } }),
    cache: "no-store"
  });
  const publicResult = await publicResponse.json();
  if (!publicResponse.ok || !publicResult.ok) throw new Error(publicResult.error || "Falha ao publicar oferta no catálogo público.");

  const queueUpdate = await supabase.from("ofertas_fila").update({ status: "aprovada" }).eq("id", row.id);
  if (queueUpdate.error) throw queueUpdate.error;
  return curated.codigo_publico;
}
async function approveAndPublish() {
  await refreshSession();
  if (currentPublishedRow?._published) return savePublishedOffer();
  const row = await saveQueueRow();
  const payload = prepararRascunhoParaPublicacao(await collectEditorPayload());
  payload.fixar_topo = $("pinTop").checked;
  const codigo = await publicarRascunho(row, payload);
  status("appStatus", "Oferta publicada na curadoria e no catálogo público com código " + codigo + ".", "success");
  await Promise.all([loadQueue(), loadPublishedOffers(), loadNetworks()]);
  setTab("queue");
}
async function publicarFilaSelecionada() {
  await refreshSession();
  const selected = queueRows.filter((row) => selectedQueueIds.has(String(row.id)));
  if (!selected.length) return;
  const button = $("publishSelectedQueueButton");
  button.disabled = true;
  status("appStatus", "Publicando " + selected.length + " oferta(s) selecionada(s)...", "");
  const result = await publicarSelecionadosDaFila(selected, (row) =>
    publicarRascunho(row, prepararRascunhoParaPublicacao(row)));
  selectedQueueIds.clear();
  await Promise.all([loadQueue(), loadPublishedOffers(), loadNetworks()]);
  const summary = result.publicados.length + " publicada(s)";
  const errors = result.falhas.length ? "; " + result.falhas.length + " com erro: " + result.falhas.map((item) => item.error).join(" | ") : "";
  status("appStatus", "Publicação em lote concluída: " + summary + errors, result.falhas.length ? "error" : "success");
}
async function excluirFilaSelecionada() {
  await refreshSession();
  const ids = [...selectedQueueIds];
  if (!ids.length) return;
  if (!window.confirm("Excluir definitivamente " + ids.length + " rascunho(s) selecionado(s) da fila?")) return;
  const removed = await excluirSelecionadosDaFila(supabase, ids);
  selectedQueueIds.clear();
  await loadQueue();
  status("appStatus", removed + " rascunho(s) excluído(s) da fila.", "success");
}
async function handleError(error) {
  const message = error?.message || "Ocorreu um erro inesperado.";
  status("appStatus", message, "error");
}
function isAdminSession(nextSession) {
  return String(nextSession?.user?.email || "").trim().toLowerCase() === ADMIN_EMAIL;
}

async function applyAuthSession(nextSession) {
  if (!nextSession) {
    session = null;
    $("adminView").classList.add("hidden");
    $("loginView").classList.remove("hidden");
    return;
  }

  if (!isAdminSession(nextSession)) {
    session = null;
    $("adminView").classList.add("hidden");
    $("loginView").classList.remove("hidden");
    status("loginStatus", "Acesso restrito ao administrador.", "error");
    try {
      await supabase.auth.signOut();
    } catch (error) {
      status("loginStatus", "Acesso restrito ao administrador. Não foi possível encerrar a sessão automaticamente: " + (error.message || "erro de autenticação"), "error");
    }
    return;
  }

  session = nextSession;
  status("loginStatus", "");
  try {
    await loadAdminData();
  } catch (error) {
    $("adminView").classList.add("hidden");
    $("loginView").classList.remove("hidden");
    handleError(error);
  }
}

async function boot() {
  try {
    const response = await fetch("/api/admin-config", { cache: "no-store" });
    const config = await response.json();
    if (!response.ok || !config.ok) throw new Error(config.error || "Configure SUPABASE_URL e SUPABASE_ANON_KEY nas variáveis do Cloudflare Pages.");
    supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      db: { schema: "afiliados" },
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });

    supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === "INITIAL_SESSION") return;
      queueMicrotask(() => applyAuthSession(nextSession));
    });

    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    await applyAuthSession(data.session);
  } catch (error) {
    status("loginStatus", error.message || "Não foi possível iniciar o painel.", "error");
    $("loginView").classList.remove("hidden");
    $("adminView").classList.add("hidden");
  }
}

$("googleLoginButton").addEventListener("click", async () => {
  try {
    if (!supabase) throw new Error("Configuração Supabase indisponível.");
    const button = $("googleLoginButton");
    button.disabled = true;
    status("loginStatus", "Redirecionando para o Google...");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/admin` }
    });
    if (error) throw error;
  } catch (error) {
    $("googleLoginButton").disabled = false;
    status("loginStatus", error.message || "Falha ao iniciar login com Google.", "error");
  }
});
$("logoutButton").addEventListener("click", async () => {
  try { await supabase.auth.signOut(); session = null; }
  catch (error) { handleError(error); }
});
$("refreshButton").addEventListener("click", () => loadAdminData().catch(handleError));
$("reloadQueueButton").addEventListener("click", () => loadQueue().catch(handleError));
$("queueSearch")?.addEventListener("input", renderQueue);
$("publishedSearch")?.addEventListener("input", renderPublishedOffers);
$("publishedStatusFilter")?.addEventListener("change", renderPublishedOffers);
$("selectAllQueueButton").addEventListener("click", () => {
  if (selectedQueueIds.size === queueRows.length) selectedQueueIds.clear();
  else queueRows.forEach((row) => selectedQueueIds.add(String(row.id)));
  renderQueue();
});
$("publishSelectedQueueButton").addEventListener("click", () => publicarFilaSelecionada().catch(handleError));
$("deleteSelectedQueueButton").addEventListener("click", () => excluirFilaSelecionada().catch(handleError));
$("clearPendingQueueButton").addEventListener("click", () => clearPendingQueue().catch(handleError));
$("addTelegramChannelButton").addEventListener("click", () => addTelegramChannel().catch(handleError));
$("reloadLomadeeAdvertisersButton")?.addEventListener("click", () => loadLomadeeAdvertisers({ refresh: true }));
$("syncAwinAdvertisersButton")?.addEventListener("click", () => loadAwinAdvertisers());
$("saveTelegramNicheFilterButton")?.addEventListener("click", () => saveTelegramNicheFilter().catch(handleError));
$("extend48hButton")?.addEventListener("click", () => { $("offerExpiresAt").value = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString().slice(0,16); });
$("testDestinationUrlButton")?.addEventListener("click", () => { const value = $("destinationUrl").value.trim(); try { const url = new URL(value); if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(); window.open(url.href, "_blank", "noopener,noreferrer"); } catch { status("appStatus", "Informe uma URL HTTP(S) válida para testar.", "error"); } });
$("importProductUrlButton")?.addEventListener("click", () => importProductByUrl().catch(error => { $("productImportStatus").textContent = error.message || "Falha ao importar URL."; handleError(error); }));
$("generateQuickAffiliateButton")?.addEventListener("click", () => generateQuickAffiliateLink().catch(error => { $("quickAffiliateStatus").textContent = error.message || "Falha ao gerar link."; handleError(error); }));
$("importLomadeeCampaignsButton")?.addEventListener("click", () => importLomadeeCampaigns());
$("reimportTelegramPostsButton")?.addEventListener("click", () => reimportRecentTelegramPosts().catch(handleError));
$("reprocessPendingImagesButton")?.addEventListener("click", () => reprocessPendingImages().catch(error => {
  $("telegramSyncStatus").textContent = error.message || "Falha ao restaurar imagens pendentes.";
  handleError(error);
}));
$("reprocessMagaluImagesButton").addEventListener("click", () => reprocessMagaluImages().catch((error) => {
  $("telegramSyncStatus").textContent = error.message || "Falha ao restaurar imagens Magalu.";
  handleError(error);
}));
$("syncTelegramChannelsButton").addEventListener("click", () => syncTelegramChannels().catch((error) => {
  $("telegramSyncStatus").textContent = error.message || "Falha na sincronização.";
  handleError(error);
}));
$("parseButton").addEventListener("click", () => parseMessages().catch(handleError));
$("saveParsedButton").addEventListener("click", () => saveParsedRows().catch(handleError));
$("saveDraftButton").addEventListener("click", () => saveEditorDraft().then(() => { if (!currentPublishedRow) status("appStatus", "Rascunho salvo.", "success"); }).catch(handleError));
$("approveButton").addEventListener("click", () => approveAndPublish().catch(handleError));
$("newOfferButton").addEventListener("click", () => { fillEditor(); setTab("editor"); });
$("imageUrl").addEventListener("input", updateImagePreview);
$("storeLogoUrl")?.addEventListener("input", previewStoreLogo);
$("storeLogoFile")?.addEventListener("change", previewStoreLogo);
$("saveStoreLogoButton")?.addEventListener("click", () => saveStoreLogo().catch(error => {
  $("storeLogosStatus").textContent = error.message || "Falha ao salvar logo.";
  $("storeLogosStatus").className = "muted small";
}));
$("reloadStoreLogosButton")?.addEventListener("click", () => loadStoreLogos().catch(error => {
  $("storeLogosStatus").textContent = error.message || "Falha ao atualizar lista.";
}));
$("imageFile").addEventListener("change", () => { if ($("imageFile").files?.length) uploadImage().then(updateImagePreview).catch(handleError); });
$("imageFit").addEventListener("change", updateImagePreview);
$("offerNetwork").addEventListener("change", updateImagePreview);
$("offerTitle").addEventListener("blur", () => { if (!$("offerBrand").value.trim()) $("offerBrand").value = inferirMarca($("offerTitle").value, $("offerStore").value); });
$("currentPrice").addEventListener("input", () => {
  if ($("offerType").dataset.manual === "true") return;
  $("offerType").value = Number($("currentPrice").value) > 0 ? "produto_individual" : "promocao_geral";
});
$("offerType").addEventListener("change", () => { $("offerType").dataset.manual = "true"; });
$("offerStore").addEventListener("blur", () => { if (!$("offerBrand").value.trim()) $("offerBrand").value = inferirMarca($("offerTitle").value, $("offerStore").value); });
window.addEventListener("focus", () => { if (session) loadLomadeeAdvertisers().catch(handleError); });
document.querySelectorAll(".tab").forEach((button) => button.addEventListener("click", () => setTab(button.dataset.tab)));

boot();
