const REDES = ["awin", "magalu", "lomadee", "shopee", "mercadolivre"];

const limpar = (value) => String(value ?? "").replace(/\r/g, "").trim();
const semAcentos = (value) => limpar(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "");

function detectarRede(texto) {
  const value = semAcentos(texto).toLowerCase();
  if (/\[\s*awin\s*\]|\bawin\b/.test(value)) return "awin";
  if (/\bmagalu\b|\bmagazine luiza\b/.test(value)) return "magalu";
  if (/\blomadee\b/.test(value)) return "lomadee";
  if (/\bshopee\b/.test(value)) return "shopee";
  if (/\bmercado livre\b|\bmercadolivre\b/.test(value)) return "mercadolivre";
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

function isLinhaMeta(line) {
  return /^(?:loja|anunciante|parceiro|marca|t[ií]tulo|produto|oferta|c[oó]digo|cupom|🏷|de\s*:|por\s*:|a partir de|v[aá]lido|validade|categoria|imagem|foto|url|link)\s*:/i.test(line)
    || /^(?:de|por|a partir de)\s+R\$/i.test(line)
    || /^https?:\/\//i.test(line)
    || /^(?:\[?awin\]?\s*)?lista de ofertas/i.test(semAcentos(line));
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
  if (/^\[?\s*(?:magalu|magazine luiza)\s*\]?$/.test(value)) return "magalu";
  if (/^\[?\s*lomadee\s*\]?$/.test(value)) return "lomadee";
  if (/^\[?\s*shopee\s*\]?$/.test(value)) return "shopee";
  if (/^\[?\s*mercado livre\s*\]?$/.test(value)) return "mercadolivre";
  return "";
}

function dividirBlocos(texto, rede) {
  let clean = limpar(texto)
    .replace(/^\s*\[\s*awin\s*\]\s*lista de ofertas\s*:?\s*$/gim, "")
    .replace(/^\s*\[?\s*(?:awin|magalu|magazine luiza|lomadee|shopee|mercado livre)\s*\]?\s*$/gim, "")
    .replace(/^\s*(?:mensagem encaminhada|encaminhada)\s*:?\s*$/gim, "");
  const paragraphs = clean.split(/\n\s*\n+/).map(limpar).filter(Boolean);
  if (rede === "magalu" && /TOP ITENS\\s*:/i.test(clean) && !/c[oó]digo\\s*:/i.test(clean) && !/\\bpor(?:\\s+apenas)?\\s+R\\$/i.test(clean)) {
    return [clean];
  }
  let blocks = paragraphs.length > 1 ? paragraphs : [clean];
  if (blocks.length === 1) {
    const lines = clean.split("\n");
    const split = [];
    let current = [];
    for (const line of lines) {
      const startsItem = /^[\s]*(?:🔥|⚡|🛍️?|🎟️?|📌|\d+[.)]|[-•▪️])\s*/u.test(line);
      const hasOfferSignal = current.some((item) => /https?:\/\/|R\$|cupom\s*:/i.test(item));
      if (startsItem && hasOfferSignal) {
        split.push(current.join("\n"));
        current = [];
      }
      current.push(line);
    }
    if (current.length) split.push(current.join("\n"));
    blocks = split;
  }
  return blocks
    .map((block) => block.split("\n").filter((line) => !/^\s*\[\s*awin\s*\]\s*lista de ofertas/i.test(line)).join("\n").trim())
    .filter((block) => block && (/https?:\/\//i.test(block) || /R\$|cupom\s*:|c[oó]digo\s*:/i.test(block) || /TOP ITENS\s*:/i.test(block)));
}

function parsearBloco(block, redeFallback, options = {}) {
  const rede = detectarRede(block) === "outros" ? redeFallback : detectarRede(block);
  const lines = block.split("\n").map(limpar).filter(Boolean);
  const get = (regex) => {
    for (const line of lines) {
      const match = line.match(regex);
      if (match) return limpar(match[1]);
    }
    return "";
  };
  const loja = get(/^(?:🏬\s*)?(?:loja|anunciante|parceiro|marca)\s*:\s*(.+)$/i)
    || (rede === "magalu" && /magazine luiza/i.test(block) ? "Magazine Luiza" : "");
  const codigo = get(/^c[oó]digo\s*:\s*([\w-]+)/i);
  const cupom = get(/^(?:🏷\s*)?cupom\s*:\s*([\w-]+)/i);
  const titleExplicit = get(/^(?:t[ií]tulo|produto|oferta)\s*:\s*(.+)$/i);
  const titleLine = lines.find((line) => !isLinhaMeta(line) && !/^TOP ITENS\s*:/i.test(line));
  const titulo = limparTitulo(titleExplicit || titleLine || (rede === "magalu" ? "Oferta Magalu" : "Oferta"));
  const deMatch = block.match(/\bde\s+R\$\s*([\d.]+(?:,\d{1,2})?)/i);
  const porMatch = block.match(/\b(?:por\s+apenas|por|a partir de)\s+R\$\s*([\d.]+(?:,\d{1,2})?)/i);
  const urls = [...block.matchAll(/https?:\/\/[^\s<>]+/gi)].map((match) => match[0].replace(/[),.;]+$/, ""));
  const imagemUrl = get(/^(?:imagem|foto)\s*:\s*(https?:\/\/\S+)/i);
  const urlOferta = urls.find((url) => url !== imagemUrl) || "";
  const validade = extrairValidade(block, options);
  const isTopItens = /TOP ITENS\s*:/i.test(block) && !codigo && !porMatch && !titleExplicit;
  const descricao = lines.filter((line) => line !== titleLine && !isLinhaMeta(line) && !/^TOP ITENS\s*:/i.test(line) && !/^🔥|^⚡|^🛍/u.test(line)).join(" ").trim();
  return {
    origem: "telegram_parser",
    rede: REDES.includes(rede) ? rede : "outros",
    tipo: isTopItens ? "aviso_categoria" : "produto",
    anunciante: loja || (rede === "magalu" ? "Magazine Luiza" : rede === "awin" ? "Anunciante Awin" : rede === "lomadee" ? "Anunciante Lomadee" : "Loja parceira"),
    codigo_externo: codigo || null,
    titulo: isTopItens ? "TOP ITENS — aviso de categoria" : titulo,
    descricao: isTopItens ? block : (descricao || null),
    categoria: isTopItens ? "aviso_categoria" : null,
    cupom: cupom || null,
    preco_original: valorBRL(deMatch?.[1]),
    preco_atual: valorBRL(porMatch?.[1]),
    validade_de: null,
    validade_ate: validade,
    url_original: urlOferta || null,
    url_afiliado: urlOferta || null,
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
  for (const line of text.split("\\n")) {
    const headerNetwork = detectarCabecalhoRede(line);
    if (headerNetwork) {
      if (currentLines.some((item) => item.trim())) groups.push({ text: currentLines.join("\\n"), network: currentNetwork });
      currentLines = [line];
      currentNetwork = headerNetwork;
    } else {
      currentLines.push(line);
    }
  }
  if (currentLines.some((item) => item.trim())) groups.push({ text: currentLines.join("\\n"), network: currentNetwork });
  return groups.flatMap((group) => {
    const detected = detectarRede(group.text);
    const network = detected === "outros" ? group.network : detected;
    const groupOptions = { ...options, messageDate: dataMensagem(group.text) || options.messageDate || null };
    return dividirBlocos(group.text, network).map((block) => parsearBloco(block, network, groupOptions));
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
