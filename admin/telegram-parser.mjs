const REDES = ["awin", "magalu", "lomadee", "shopee", "mercadolivre", "amazon", "outros"];

const limpar = (value) => String(value ?? "").replace(/\r/g, "").trim();
const semAcentos = (value) => limpar(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const PADRAO_MAGALU = /magazinevoce\.com\.br|magazineluiza\.com\.br|divulgador\.magalu\.com|maga\.lu|magalu\.vc|magazineadbertolani|\bmagalu\b|\bmagazine\s+luiza\b/i;
function imagemMagaluPermanente(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (url.protocol !== "https:" || url.username || url.password) return "";
    const host = url.hostname.toLowerCase();
    if (host === "telegram.org" || host.endsWith(".telegram.org") || host === "telesco.pe" || host.endsWith(".telesco.pe")) return "";
    if (/placeholder|no[-_]?image|image[-_]?not[-_]?available|unavailable/i.test(url.pathname + url.search)) return "";
    return url.toString();
  } catch { return ""; }
}

function isTemporaryTelegramUrl(value) {
  try {
    const host = new URL(String(value || "")).hostname.toLowerCase();
    return host === "telegram.org" || host.endsWith(".telegram.org") || host === "telesco.pe" || host.endsWith(".telesco.pe");
  } catch { return false; }
}

export function detectarRede(texto) {
  const value = semAcentos(texto).toLowerCase();
  if (/🏷️?\s*(?!cupom\b)[A-Z0-9][A-Z0-9 &.-]{2,}/iu.test(texto) || /\[\s*awin\s*\]|\bawin\b/.test(value)) return "awin";
  if (PADRAO_MAGALU.test(value) || /\[\s*oficial\s*\]\s*influenciador\s+magalu|\bc[oó]digo\s*:|\btop itens\s*:/i.test(value)) return "magalu";
  if (/\blomadee\b|ofertas\s+lomadee|🔥\s*loja\s*:/u.test(value)) return "lomadee";
  if (/\bshopee\b/.test(value)) return "shopee";
  if (/\bmercado livre\b|\bmercadolivre\b|afiliados e criadores mercado livre|mercadolivre\.com|meli\.la|bit\.ly\//.test(value)) return "mercadolivre";
  if (/\bamazon\b|amzn\.to|amazon\.com(?:\.br)?/.test(value)) return "amazon";
  return "outros";
}


function valorBRL(value) {
  if (!value) return null;
  const raw = String(value).replace(/[^\d.,-]/g, "");
  if (!raw) return null;
  const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
  const valueNumber = Number(normalized);
  return Number.isFinite(valueNumber) ? valueNumber : null;
}

function dataLocalISO(date, timeZone = "America/Sao_Paulo") {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function dataMensagem(texto) {
  const match = texto.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
  if (!match) return null;
  const [, day, month, year] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day), 12);
  if (date.getFullYear() !== Number(year) || date.getMonth() !== Number(month) - 1 || date.getDate() !== Number(day)) return null;
  return year + "-" + month + "-" + day;
}

function extrairValidade(texto, options = {}) {
  const explicit = texto.match(/v[aá]lido\s+at[eé]\s*:?\s*(\d{2}\/\d{2}\/\d{4})/i);
  if (explicit) {
    const [, day, month, year] = explicit[1].match(/(\d{2})\/(\d{2})\/(\d{4})/);
    return year + "-" + month + "-" + day;
  }
  if (/v[aá]lido\s+somente\s+hoje/i.test(texto)) {
    return dataMensagem(texto) || options.messageDate || dataLocalISO(options.now instanceof Date ? options.now : new Date(), options.timeZone);
  }
  return null;
}

function isCondicaoParcelamentoOuPreco(line) {
  const value = limpar(line);
  return /^(?:em\s+)?\d+\s*x\s+de\s+R\$/i.test(value)
    || /^R\$\s*[\d.,]+/i.test(value)
    || /^(?:ou\s+)?\d+\s*x\s+de\s+R\$/i.test(value);
}

function isLinhaMeta(line) {
  return /^(?:🔥\s*loja|loja|anunciante|parceiro|marca|t[ií]tulo|produto|oferta|c[oó]digo|cupom|🏷|de\s*:|por\s*:|a partir de|v[aá]lido|validade|categoria|imagem|foto|url|link)\s*:/i.test(line)
    || /^(?:de|por|a partir de)\s+R\$/i.test(line)
    || isCondicaoParcelamentoOuPreco(line)
    || /^🏷️?\s+[A-Z0-9]/u.test(line)
    || /^https?:\/\//i.test(line)
    || /^(?:\[?awin\]?\s*)?lista de ofertas/i.test(semAcentos(line));
}

function isChamadaPromocionalMagalu(line) {
  const normalized = semAcentos(line)
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ").trim().toLowerCase();
  return /^(?:a lu recomenda|olha essa oferta|achado do dia(?: no magalu)?|esse preco ta demais|promocao incrivel|oferta natalina(?: do influ)?|oferta influ|aproveite+|corree+|bora vender|o descontou aumentou)(?:\s|$)/i.test(normalized);
}

export function anuncianteConsumidor(rede, anunciante, contexto = "") {
  if (rede === "magalu" || PADRAO_MAGALU.test([anunciante, contexto].join(" ")) || /parceiro\s+magalu|magazine\s+luiza/i.test(String(anunciante || ""))) return "Magazine Luiza";
  if (rede === "mercadolivre" || /mercado\s+livre/i.test(String(anunciante || ""))) return "Mercado Livre";
  if (rede === "lomadee") return limpar(anunciante);
  return limpar(anunciante) || "loja parceira";
}

function extrairParcelamento(texto) {
  const match = String(texto || "").match(/(?:\bou\s*)?(\d{1,2}x\s+de\s+R\$\s*[\d.]+(?:,\d{1,2})?(?:\s+sem\s+juros)?)/i);
  if (match) return match[1].replace(/\s+/g, " ").trim();
  return /\bno\s+pix\b/i.test(String(texto || "")) ? "Preço promocional no Pix." : "";
}

function descricaoIndividual(texto, cupom, anunciante, rede) {
  const partes = [];
  const parcelamento = extrairParcelamento(texto);
  if (parcelamento) partes.push(parcelamento);
  if (cupom) partes.push("Cupom: " + String(cupom).trim().toUpperCase() + ".");
  partes.push("Oferta verificada na loja oficial " + anuncianteConsumidor(rede, anunciante) + ". Confira disponibilidade, prazo de entrega e condições atualizadas diretamente no site parceiro.");
  return partes.join(" ");
}

function descricaoVitrine(cupons = []) {
  const codigos = [...new Set((cupons || []).map((item) => String(item || "").trim().toUpperCase()).filter(Boolean))];
  const cupomTexto = codigos.length ? "Cupons disponíveis: " + codigos.join(", ") + ". " : "";
  return "Seleção especial de ofertas na loja oficial Magazine Luiza. " + cupomTexto + "Confira os produtos participantes diretamente na vitrine.";
}

function limparTitulo(line) {
  return limpar(line)
    .replace(/^[\s\p{Extended_Pictographic}🔥⚡🛍️🏷️🎟️📌⭐💥➡️👉✅•▪️\-–—]+/u, "")
    .replace(/^(?:produto|t[ií]tulo|oferta)\s*:\s*/i, "")
    .trim();
}

function detectarCabecalhoRede(line) {
  const value = semAcentos(line).toLowerCase().trim();
  if (/^\[?\s*awin\s*\]?\s*(?:lista de ofertas)?\s*:?$/.test(value)) return "awin";
  if (/^\[?\s*(?:magalu|magazine luiza)\s*\]?$/.test(value)
    || /^\[\s*oficial\s*\]\s*influenciador\s+magalu/.test(value)) return "magalu";
  if (/^\[?\s*lomadee\s*\]?$/.test(value) || /^ofertas\s+lomadee/.test(value)) return "lomadee";
  if (/^\[?\s*shopee\s*\]?$/.test(value)) return "shopee";
  if (/^\[?\s*amazon\s*\]?$/.test(value)) return "amazon";
  if (/^\[?\s*mercado livre\s*\]?$/.test(value)
    || /^afiliados e criadores mercado livre brasil/.test(value)) return "mercadolivre";
  return "";
}


function dividirBlocos(texto, rede) {
  let clean = limpar(texto)
    .replace(/^\s*\[\s*awin\s*\]\s*lista de ofertas\s*:?\s*$/gim, "")
    .replace(/^\s*\[?\s*(?:awin|magalu|magazine luiza|lomadee|shopee|amazon|mercado livre)\s*\]?\s*$/gim, "")
    .replace(/^\s*\[\s*oficial\s*\]\s*influenciador magalu.*$/gim, "")
    .replace(/^\s*afiliados e criadores mercado livre brasil\s*$/gim, "")
    .replace(/^\s*ofertas lomadee\s*:?\s*$/gim, "")
    .replace(/^\s*(?:mensagem encaminhada|encaminhada)\s*:?\s*$/gim, "");
  if (/\[\s*enquete\s*:/im.test(clean) || /ganhos? extras(?: em moda)?/i.test(clean)) return [];
  const hasOfferSignal = /R\$|🎟️?|\bcupom\b|\b\d{1,2}\s*%?\s*OFF\b/iu.test(clean);
  if (!hasOfferSignal && /#publi|calend[aá]rio de pagamento|pagamento dos? afiliados|comunicado interno/i.test(clean)) return [];
  if (rede === "lomadee") return /https?:\/\//i.test(clean) ? [clean] : [];
  if (rede === "magalu" && [...clean.matchAll(/\bc[oó]digo\s*:\s*[\w-]+/gi)].length === 1) return [clean];
  const paragraphs = clean.split(/\n\s*\n+/).map(limpar).filter(Boolean);
  if (rede === "magalu" && /TOP ITENS\s*:/i.test(clean) && !/c[oó]digo\s*:/i.test(clean) && !/\bpor(?:\s+apenas)?\s+R\$/i.test(clean)) return [clean];
  let blocks = paragraphs.length > 1 ? paragraphs : [clean];
  if (blocks.length === 1) {
    const split = [];
    let current = [];
    for (const line of clean.split("\n")) {
      const startsItem = /^\s*(?:🔥|⚡|🛍️?|🎟️?|📌|💥|✨|\d+[.)]|[-•▪️])\s*/u.test(line);
      const hasOfferSignal = current.some((item) => /https?:\/\/|R\$|cupom\s*:|🎟️/iu.test(item));
      if (startsItem && hasOfferSignal) { split.push(current.join("\n")); current = []; }
      current.push(line);
    }
    if (current.length) split.push(current.join("\n"));
    blocks = split;
  }
  return blocks.map((block) => block.split("\n")
    .filter((line) => !/^\s*(?:\[\s*awin\s*\]\s*lista de ofertas|afiliados e criadores mercado livre brasil|ofertas lomadee)/i.test(line))
    .join("\n").trim())
    .filter((block) => block && (/https?:\/\//i.test(block) || /R\$|\bOFF\b|cupom\s*:|c[oó]digos?\s*:|cod\s*:|mais\s+vendidos\s*:|🎟️?|TOP ITENS\s*:/i.test(block)));
}


function validadeMercadoLivre(texto, options = {}) {
  if (/v[aá]lidos? somente hoje/i.test(texto)) {
    return dataMensagem(texto) || options.messageDate || dataLocalISO(options.now instanceof Date ? options.now : new Date(), options.timeZone);
  }
  const match = texto.match(/(?:v[aá]lidos? somente em|v[aá]lido at[eé]|\*v[aá]lidos? at[eé])\s*(\d{2})[./](\d{2})/i);
  if (!match) return null;
  const now = options.now instanceof Date ? options.now : new Date();
  const year = Number((options.messageDate || dataLocalISO(now, options.timeZone)).slice(0, 4));
  return year + "-" + match[2] + "-" + match[1];
}

function parsearMercadoLivre(block, options = {}) {
  const lines = block.split("\n").map(limpar).filter(Boolean);
  const urls = [...block.matchAll(/https?:\/\/[^\s<>]+/gi)].map((m) => m[0].replace(/[),.;]+$/, ""));
  const url = urls[0] || "";
  const coupon = block.match(/🎟️?\s*([\w-]+)\s*👉\s*(\d{1,2}%\s*OFF|R\$\s*[\d.,]+\s*OFF)/iu);
  if (coupon) {
    const couponLine = lines.findIndex((line) => /🎟️?\s*[\w-]+\s*👉/iu.test(line));
    const category = lines[couponLine + 1] && !/compra mín|desconto máx|v[aá]lid|https?:\/\//i.test(lines[couponLine + 1]) ? lines[couponLine + 1] : "";
    const rules = lines.filter((line) => /compra mín\.?|desconto máx/i.test(line)).join(" ");
    const discount = coupon[2].replace(/\s+/g, " ").trim();
    return {
      origem: "telegram_parser", rede: "mercadolivre", tipo: "cupom",
      anunciante: "Mercado Livre", codigo_externo: null,
      titulo: category ? "Cupom Mercado Livre — " + category : "Cupom Mercado Livre",
      descricao: [discount, rules].filter(Boolean).join(" | ") || null,
      categoria: category || null, cupom: coupon[1],
      preco_original: null, preco_atual: null, validade_de: null, validade_ate: validadeMercadoLivre(block, options),
      url_original: url || null, url_afiliado: url || null, imagem_url: null,
      imagem_origem: "nenhuma", enquadramento_imagem: "contain", status: "pendente",
      texto_bruto: block, hash_dedup: ["mercadolivre", coupon[1], category, url].join("|").toLowerCase()
    };
  }
  const titleLine = lines.find((line) => /[🔥⚡🛍💥✨]/u.test(line)) || lines.find((line) => !/^(?:de|por)\s+R\$/i.test(line));
  const title = limparTitulo(titleLine || "Oferta Mercado Livre");
  const prices = block.match(/de\s+R\$\s*([\d.]+(?:,\d{1,2})?)\s+por\s+R\$\s*([\d.]+(?:,\d{1,2})?)(?:\s+no\s+pix)?/i);
  if (!prices || !url) return null;
  return {
    origem: "telegram_parser", rede: "mercadolivre", tipo: "produto",
    anunciante: "Mercado Livre", codigo_externo: null, titulo: title,
    descricao: descricaoIndividual(block, "", "Mercado Livre", "mercadolivre"),
    categoria: null, cupom: null, preco_original: valorBRL(prices[1]), preco_atual: valorBRL(prices[2]),
    validade_de: null, validade_ate: null, url_original: url, url_afiliado: url, imagem_url: null,
    imagem_origem: "nenhuma", enquadramento_imagem: "contain", status: "pendente",
    texto_bruto: block, hash_dedup: ["mercadolivre", title, url].join("|").toLowerCase()
  };
}

function isHomeGenericaMagalu(value, affiliateId = "") {
  try {
    const url = new URL(String(value || "").trim());
    if (!/(^|\.)magazinevoce\.com\.br$/i.test(url.hostname)) return false;
    const segments = url.pathname.split("/").filter(Boolean);
    const slug = normalizarAffiliateIdMagalu(affiliateId);
    return segments.length === 0 || (Boolean(slug) && segments.length === 1 && segments[0].toLowerCase() === slug);
  } catch { return false; }
}

function normalizarAffiliateIdMagalu(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  let slug = raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      if (!/(^|\.)magazinevoce\.com\.br$/i.test(url.hostname)) return "";
      slug = url.pathname.split("/").filter(Boolean)[0] || "";
    } catch { return ""; }
  } else {
    slug = raw.replace(/^\/+|\/+$/g, "").split("/")[0] || "";
  }
  return /^[a-z0-9][a-z0-9_-]{2,}$/i.test(slug) ? slug.toLowerCase() : "";
}

function parsearMagaluVitrine(block, options = {}) {
  const linhas = block.split("\n").map(limpar).filter(Boolean)
    .filter((line) => !/^\s*(?:\[\s*magalu\s*\]|\[\s*foto\s*\])\s*$/i.test(line))
    .filter((line) => !/^\s*(?:👇\s*clique no bot[aã]o abaixo|🚚\s*consulte as condi[cç][õo]es|🔍\s*consulte seu cep)/i.test(line));
  const texto = linhas.join("\n");
  const markerRegex = /(?:TOP\s+ITENS\s*:\s*|Mais\s+vendidos\s*:\s*|C[oó]digos?\s*:\s*|Cod\s*:\s*)/i;
  const markerMatch = markerRegex.exec(texto);
  if (!markerMatch) return null;
  const afterMarker = texto.slice(markerMatch.index + markerMatch[0].length);
  const codeLines = afterMarker.split("\n").filter((line) =>
    !/(?:cupom|🎟|🏷|\bOFF\b|R\$|https?:\/\/|v[aá]lido|consulte|clique)/i.test(line)
  );
  const codes = [];
  const seen = new Set();
  for (const line of codeLines) {
    for (const match of line.matchAll(/[a-z0-9]{7,12}/gi)) {
      const code = match[0].toLowerCase();
      if (!seen.has(code) && /\d/.test(code)) {
        seen.add(code);
        codes.push(code);
      }
    }
  }
  if (codes.length < 2 || /\bpor(?:\s+apenas)?\s+R\$\s*\d/i.test(texto)) return null;

  const cupons = [];
  for (const match of texto.matchAll(/(?:(?:🏷️?\s*)?cupom\s*:\s*|🎟️?\s*(?:use\s+o\s+cupom(?:\s+especial)?\s*:?\s*)?)([A-Z0-9_-]{4,24})/giu)) {
    const code = match[1].toUpperCase();
    if (!cupons.includes(code)) cupons.push(code);
  }
  const desconto = (texto.match(/R\$\s*[\d.]+(?:,\d{1,2})?\s*OFF|\b\d{1,2}\s*%\s*OFF/i) || [])[0]
    ?.replace(/\s+/g, " ").trim() || "";
  const excluded = /^(?:TOP\s+ITENS\s*:|mais\s+vendidos\s*:|c[oó]digos?\s*:|cod\s*:|cupom\s*:|🏷|🎟|https?:\/\/|imagem\s*:|foto\s*:|de\s+R\$|por\s+R\$|R\$.*OFF|\d{1,2}\s*%\s*OFF|v[aá]lido|👇|🚚|🔍|o\s+descontou\s+aumentou|bora\s+vender|ganhe\b|use\s+o\s+cupom)/i;
  const contemCodigoProduto = (line) => [...line.matchAll(/[a-z0-9]{7,12}/gi)].some((match) => /\d/.test(match[0]));
  const chamada = /^(?:o\s+descontou\s+aumentou|bora\s+vender|esse\s+preço\s+tá\s+demais|achado\s+do\s+dia|a\s+lu\s+recomenda|olha\s+essa\s+oferta|promoção\s+incrível|oferta\s+natalina|oferta\s+influ|aproveite+|corree+)\b/i;
  const limparCategoria = (value) => limparTitulo(value)
    .replace(/[\p{Extended_Pictographic}\uFE0F]+/gu, " ")
    .replace(/[!]+/g, " ").replace(/\s+/g, " ").trim()
    .toLocaleLowerCase("pt-BR")
    .replace(/(^|\s)(\p{L})/gu, (_, space, letter) => space + letter.toLocaleUpperCase("pt-BR"));
  const categoriaDaFrase = texto.match(/\b(?:categoria\s+de|seleção\s+de\s+itens\s+de|itens\s+de|seleção\s+de)\s+([^\n.!]+)/i)?.[1]
    ?.replace(/(?:\s*[🔗💙✨🎉🤩🛍️🍳🥛]+)+$/u, "").trim();
  const categoryLine = linhas.find((line) => !excluded.test(line) && !chamada.test(line)
    && !contemCodigoProduto(line) && !/^\[\d{2}\/\d{2}\/\d{4}/.test(line));
  const categoria = limparCategoria(categoriaDaFrase || categoryLine || "Ofertas selecionadas");
  const titulo = "Seleção " + categoria + " Magalu" + (desconto ? " — " + desconto : "");
  const slug = normalizarAffiliateIdMagalu(options.magaluAffiliateId || options.affiliate_id) || "magazineadbertolani";
  const urls = [...texto.matchAll(/https?:\/\/[^\s<>]+/gi)].map((match) => match[0].replace(/[),.;]+$/, "")).filter((url) => !isTemporaryTelegramUrl(url));
  return {
    origem: "telegram_parser", rede: "magalu", tipo: "vitrine_magalu", badge: "Vitrine Magalu",
    anunciante: "Magazine Luiza", codigo_externo: null, codigos_produto: codes,
    titulo, descricao: descricaoVitrine(cupons),
    categoria: categoria, cupom: cupons[0] || null, cupons_adicionais: cupons.slice(1),
    preco_original: null, preco_atual: null, validade_de: null, validade_ate: extrairValidade(texto, options),
    url_original: urls[0] || null,
    url_afiliado: "https://www.magazinevoce.com.br/" + slug + "/busca/" + codes.join("+") + "/",
    imagem_url: imagemMagaluPermanente(options.telegramImageUrl) || "/assets/img/capa-magalu-vitrine.svg",
    imagem_origem: imagemMagaluPermanente(options.telegramImageUrl) ? "link_colado" : "capa_vitrine",
    enquadramento_imagem: "cover", status: "pendente", texto_bruto: block,
    hash_dedup: ["magalu-vitrine", cupons[0] || codes.join("+")].join("|").toLowerCase()
  };
}

function parsearMagaluOficial(block, options = {}) {
  const linhas = block.split("\n").map(limpar).filter(Boolean)
    .filter((line) => !/^\s*\[\s*magalu\s*\]\s*$/i.test(line))
    .filter((line) => !/^\s*\[\s*foto\s*\]\s*$/i.test(line))
    .filter((line) => !/^\s*(?:👇\s*clique no bot[aã]o abaixo|🚚\s*consulte as condi[cç][õo]es|🔍\s*consulte seu cep)/i.test(line));
  const texto = linhas.join("\n");
  const vitrine = parsearMagaluVitrine(block, options);
  if (vitrine) return vitrine;
  const codigo = (texto.match(/\bc[oó]digo\s*:\s*([\w-]+)/i) || [])[1] || "";
  const cupom = (texto.match(/(?:🏷️?\s*cupom\s*:\s*|🎟️?\s*use o cupom especial\s*:?\s*)([\w-]+)/iu) || [])[1] || "";
  const preco = (texto.match(/\b(?:por apenas|a partir de)\s+R\$\s*([\d.]+(?:,\d{1,2})?)/i) || [])[1] || "";
  const deLine = linhas.find((line) => /^de\s+R\$\s*/i.test(line));
  const precoOriginal = (deLine?.match(/^de\s+R\$\s*([\d.]+(?:,\d{1,2})?)/i) || [])[1] || "";
  const topItens = /\bTOP ITENS\s*:/i.test(texto) && !codigo && !preco;
  const imagemInformada = (texto.match(/^\s*imagem\s*:\s*(https:\/\/\S+)/im) || [])[1] || "";
  const imagemExplicita = imagemMagaluPermanente(imagemInformada);
  const imagemTelegram = !topItens ? (() => {
    try {
      const url = new URL(String(options.telegramImageUrl || "").trim());
      const host = url.hostname.toLowerCase();
      if (url.protocol !== "https:" || url.username || url.password
        || !(host === "telesco.pe" || host.endsWith(".telesco.pe") || /^cdn\d+\.telegram\.org$/.test(host))
        || /placeholder|no[-_]?image|image[-_]?not[-_]?available|unavailable/i.test(url.pathname + url.search)) return "";
      return url.toString();
    } catch { return ""; }
  })() : "";
  const imagemUrl = /logo_influ_magalu/i.test(imagemExplicita)
    ? (imagemTelegram || imagemExplicita) : (imagemExplicita || imagemTelegram);
  const imagemOrigem = /logo_influ_magalu/i.test(imagemExplicita) && imagemTelegram
    ? "telegram_post" : imagemExplicita ? "link_colado" : imagemTelegram ? "telegram_post" : "nenhuma";
  const urls = [...texto.matchAll(/https?:\/\/[^\s<>]+/gi)].map((match) => match[0].replace(/[),.;]+$/, ""));
  const urlOriginal = urls.find((url) => url !== imagemInformada && !isTemporaryTelegramUrl(url)) || "";
  const excluded = /^(?:c[oó]digo\s*:|de\s+R\$|(?:por apenas|a partir de|por)\s+R\$|(?:em\s+)?\d+\s*x\s+de\s+R\$|R\$\s*[\d.,]+|ou\s+\d+x\s+de\s+R\$|(?:🏷️?\s*cupom|🎟️?\s*(?:use\s+o\s+cupom(?:\s+especial)?|cupom))|use\s+o\s+cupom|imagem\s*:|https?:\/\/|TOP ITENS\s*:|mais vendidos\s*:|c[oó]digos?\s*:|\[\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}\]\s*\[\s*oficial\s*\]\s*influenciador\s+magalu|\d{2}\/\d{2}\/\d{4}|\[\s*oficial\s*\]\s*influenciador\s+magalu|👇|🚛|🚚|🔍|consulte\s+(?:as\s+condi[cç][õo]es|seu\s+cep)|clique\s+no\s+bot[aã]o|frete\s+para\s+sua\s+regi[aã]o)/i;
  const titleLine = linhas.find((line) => !excluded.test(line) && !isCondicaoParcelamentoOuPreco(line) && !isChamadaPromocionalMagalu(line));
  const titulo = topItens ? "Cupom Magalu — TOP ITENS" : limparTitulo(titleLine || "Oferta Magalu");
  const descricao = topItens
    ? descricaoVitrine(cupom ? [cupom] : [])
    : descricaoIndividual(texto, cupom, "Magazine Luiza", "magalu");
  const slug = normalizarAffiliateIdMagalu(options.magaluAffiliateId || options.affiliate_id);
  const urlAfiliado = slug
    ? "https://www.magazinevoce.com.br/" + slug + "/" + (codigo ? "p/" + encodeURIComponent(codigo) + "/" : "")
    : urlOriginal;
  return {
    origem: "telegram_parser",
    rede: "magalu",
    tipo: topItens ? "cupom" : "produto",
    anunciante: "Magazine Luiza",
    codigo_externo: codigo || null,
    titulo,
    descricao: descricao || (topItens ? "Promoção por categoria Magalu." : null),
    categoria: topItens ? "TOP ITENS" : null,
    cupom: cupom || null,
    preco_original: valorBRL(precoOriginal),
    preco_atual: valorBRL(preco),
    validade_de: null,
    validade_ate: extrairValidade(texto, options),
    url_original: urlOriginal || null,
    url_afiliado: urlAfiliado || null,
    imagem_url: imagemUrl || null,
    imagem_origem: imagemOrigem,
    enquadramento_imagem: "contain",
    status: "pendente",
    texto_bruto: block,
    hash_dedup: ["magalu", codigo, titulo, cupom, urlOriginal].map((value) => semAcentos(value).toLowerCase()).join("|")
  };
}

function parsearBloco(block, redeFallback, options = {}) {
  if ((redeFallback === "magalu" || detectarRede(block) === "magalu")) {
    const vitrine = parsearMagaluVitrine(block, options);
    if (vitrine) return vitrine;
  }
  const redeDetectada = detectarRede(block);
  const rede = REDES.includes(redeFallback) && redeFallback !== "outros"
    ? redeFallback
    : redeDetectada === "outros" ? redeFallback : redeDetectada;
  if (rede === "mercadolivre") return parsearMercadoLivre(block, options);
  const lines = block.split("\n").map(limpar).filter(Boolean);
  const get = (regex) => {
    for (const line of lines) {
      const match = line.match(regex);
      if (match) return limpar(match[1]);
    }
    return "";
  };
  const loja = get(/^(?:🏬\s*|🔥\s*)?(?:loja|anunciante|parceiro|marca)\s*:\s*(.+)$/i) || get(/^🏷️?\s+(.+)$/u)
    || (rede === "magalu" && /magazine luiza/i.test(block) ? "Magazine Luiza" : "");
  const codigo = get(/^c[oó]digo\s*:\s*([\w-]+)/i);
  const cupom = get(/^(?:🏷️?\s*)?cupom\s*:\s*([\w-]+)/i);
  const titleExplicit = get(/^(?:t[ií]tulo|produto|oferta)\s*:\s*(.+)$/i);
  const titleLine = lines.find((line) => !isLinhaMeta(line) && !isCondicaoParcelamentoOuPreco(line) && !/^TOP ITENS\s*:/i.test(line)
    && !(rede === "magalu" && isChamadaPromocionalMagalu(line)));
  const rawTitle = titleExplicit || titleLine || (rede === "magalu" ? "Oferta Magalu" : "Oferta");
  const titulo = /^https?:\/\//i.test(rawTitle) ? "Oferta" : limparTitulo(rawTitle);
  const deLine = lines.find((line) => /^de\s+R\$\s*/i.test(line));
  const deMatch = deLine?.match(/^de\s+R\$\s*([\d.]+(?:,\d{1,2})?)/i) || null;
  const porMatch = block.match(/\b(?:por\s+apenas|por|a partir de)\s+R\$\s*([\d.]+(?:,\d{1,2})?)/i);
  const urls = [...block.matchAll(/https?:\/\/[^\s<>]+/gi)].map((match) => match[0].replace(/[),.;]+$/, ""));
  const imagemUrl = get(/^(?:imagem|foto)\s*:\s*(https?:\/\/\S+)/i);
  const urlOferta = urls.find((url) => url !== imagemUrl && !isTemporaryTelegramUrl(url)) || "";
  const magaluSlug = rede === "magalu" ? normalizarAffiliateIdMagalu(options.magaluAffiliateId || options.affiliate_id) : "";
  const urlAfiliado = magaluSlug
    ? "https://www.magazinevoce.com.br/" + magaluSlug + "/" + (codigo ? "p/" + encodeURIComponent(codigo) + "/" : "")
    : urlOferta;
  const validade = extrairValidade(block, options);
  const isTopItens = /TOP ITENS\s*:/i.test(block) && !codigo && !porMatch && !titleExplicit;
  const anunciante = loja || (rede === "magalu" ? "Magazine Luiza" : rede === "mercadolivre" ? "Mercado Livre" : rede === "awin" ? "Anunciante Awin" : rede === "lomadee" ? "" : "Loja parceira");
  const descricao = isTopItens
    ? descricaoVitrine(cupom ? [cupom] : [])
    : descricaoIndividual(block, cupom, anunciante, rede);
  return {
    origem: "telegram_parser",
    rede: REDES.includes(rede) ? rede : "outros",
    tipo: isTopItens ? "aviso_categoria" : "produto",
    anunciante: anuncianteConsumidor(rede, anunciante, block),
    codigo_externo: codigo || null,
    titulo: isTopItens ? "TOP ITENS — aviso de categoria" : titulo,
    descricao: descricao || null,
    categoria: isTopItens ? "aviso_categoria" : null,
    cupom: cupom || null,
    preco_original: valorBRL(deMatch?.[1]),
    preco_atual: valorBRL(porMatch?.[1]),
    validade_de: null,
    validade_ate: validade,
    url_original: urlOferta || null,
    url_afiliado: urlAfiliado || null,
    imagem_url: imagemUrl || null,
    imagem_origem: "nenhuma",
    enquadramento_imagem: "contain",
    status: "pendente",
    texto_bruto: block,
    hash_dedup: [rede, loja, titulo, cupom, urls[0]].map((value) => semAcentos(value).toLowerCase()).join("|")
  };
}

export function parseTelegramMessages(raw, options = {}) {
  const text = limpar(raw);
  if (!text) return [];
  const groups = [];
  let currentLines = [];
  let currentNetwork = "outros";
  for (const line of text.split("\n")) {
    const headerNetwork = detectarCabecalhoRede(line);
    if (headerNetwork) {
      if (currentLines.some((item) => item.trim())) groups.push({ text: currentLines.join("\n"), network: currentNetwork });
      currentLines = [line];
      currentNetwork = headerNetwork;
    } else {
      currentLines.push(line);
    }
  }
  if (currentLines.some((item) => item.trim())) groups.push({ text: currentLines.join("\n"), network: currentNetwork });
  return groups.flatMap((group) => {
    const detected = detectarRede(group.text);
    const network = group.network !== "outros" ? group.network : detected;
    const groupOptions = { ...options, messageDate: dataMensagem(group.text) || options.messageDate || null };
    const officialHeader = /^\s*(?:\[\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}\]\s*)?\[\s*oficial\s*\]\s*influenciador\s+magalu\s*:/im;
    if (network === "magalu") {
      if (/oferta\s+v[aá]lida\s+s[oó]\s+no\s+app|baixe\s+o\s+app|aviso\s+importante|comunicado\s+para\s+parceiros/i.test(group.text)) return [];
      const validMagaluDraft = (draft) => {
        if (!draft) return false;
        if (draft.tipo === "cupom" || draft.tipo === "aviso_categoria") return Boolean(draft.cupom && (draft.url_afiliado || draft.url_original));
        if (draft.tipo === "vitrine_magalu") return Array.isArray(draft.codigos_produto)
          && draft.codigos_produto.length >= 2 && Boolean(draft.url_afiliado || draft.url_original);
        return Number(draft.preco_atual) > 0
          && Boolean(draft.codigo_externo || draft.url_afiliado || draft.url_original)
          && !isCondicaoParcelamentoOuPreco(draft.titulo)
          && !isHomeGenericaMagalu(draft.url_afiliado || draft.url_original, groupOptions.magaluAffiliateId || groupOptions.affiliate_id)
          && !/^(?:oferta|promo[cç][aã]o|magalu)$/i.test(String(draft.titulo || "").trim());
      };
      if (officialHeader.test(group.text)) {
        const blocks = group.text.split(/(?=^\s*(?:\[\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}\]\s*)?\[\s*oficial\s*\]\s*influenciador\s+magalu\s*:)/gim)
          .filter((block) => officialHeader.test(block));
        return blocks.map((block) => parsearMagaluOficial(block, groupOptions)).filter(validMagaluDraft);
      }
      return dividirBlocos(group.text, network).map((block) => parsearBloco(block, network, groupOptions)).filter(validMagaluDraft);
    }
    return dividirBlocos(group.text, network).map((block) => parsearBloco(block, network, groupOptions)).filter(Boolean);
  });
}

export async function sha256Hex(value, cryptoProvider = globalThis.crypto) {
  if (!cryptoProvider?.subtle) throw new Error("Web Crypto indisponível para gerar o identificador.");
  const bytes = new TextEncoder().encode(String(value));
  const digest = await cryptoProvider.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function gerarCodigoPublico(oferta, cryptoProvider = globalThis.crypto) {
  const identity = [
    oferta.rede || "",
    oferta.codigo_externo || "",
    oferta.titulo || "",
    oferta.url_destino || oferta.url_afiliado || oferta.url_original || ""
  ].map((value) => semAcentos(value).toLowerCase()).join("|");
  const hash = await sha256Hex(identity, cryptoProvider);
  return "oferta-" + hash.slice(0, 10);
}
