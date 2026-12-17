const BASE = "https://ofertasincriveis.deab.com.br";
const SHARE_BASE = "https://oi.deab.com.br";

function semAcentos(valor) {
  return String(valor ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function gerarSlugProduto(produto) {
  const original = typeof produto === "string" ? produto : (produto?.titulo || produto?.title || produto?.nome || "produto");
  let slug = semAcentos(original).toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  if (slug.length > 60) {
    const corte = slug.slice(0, 60);
    slug = corte.includes("-") ? corte.slice(0, corte.lastIndexOf("-")) : corte;
  }
  return slug.replace(/^-|-$/g, "") || "produto";
}

function idSemPrefixoRede(id) {
  return String(id ?? "").trim().replace(/^(?:awin|shopee|amazon|mercadolivre|mercado-livre|meli|ml|magalu|supabase|manual)-/i, "");
}

function codigoUuidCompacto(id) {
  return String(id).replace(/-/g, "");
}

export function gerarCodigoProduto(produto = {}) {
  const id = String(produto.id ?? produto.product_id ?? produto.produto_id_externo ?? "").trim();
  if (!id) return "";
  if (/^oferta-[a-f0-9]{10}$/i.test(id)) return id.toLowerCase();
  if (/^awin_of_([a-f0-9]{10})$/i.test(id)) return "oferta-" + id.slice(8).toLowerCase();
  const rede = semAcentos(produto.rede || produto.network || produto.origem || "").toLowerCase();
  const awin = id.match(/^awin-(\d+)$/i);
  if (awin) return awin[1];
  if (/^\d+$/.test(id) && (!rede || /awin/.test(rede))) return id;
  if (/^awin-[a-f0-9]{10}$/i.test(id)) return "w" + id.slice(5);
  let prefixo = "x";
  if (/supabase|manual|curad|relamp|oferta/.test(rede) || /^(?:supabase|manual)-/i.test(id)) prefixo = "s";
  else if (/shopee/.test(rede) || /^shopee-/i.test(id)) prefixo = "h";
  else if (/amazon/.test(rede) || /^amazon-/i.test(id)) prefixo = "a";
  else if (/mercado.?livre|\bml\b|magalu/.test(rede) || /^(?:mercadolivre|mercado-livre|meli|ml|magalu)-/i.test(id)) prefixo = "m";
  else if (/awin/.test(rede) || /^awin-/i.test(id)) prefixo = "w";
  const limpo = idSemPrefixoRede(id);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(limpo);
  return prefixo + (uuid ? codigoUuidCompacto(limpo) : limpo);
}

export function gerarUrlProduto(produto, base = BASE) {
  const codigo = gerarCodigoProduto(produto);
  if (!codigo) return base + "/p/produto";
  const idCurto = /^oferta-/i.test(codigo) ? codigo.toLowerCase() : "oferta-" + codigo;
  return base + "/p/" + idCurto;
}

export function extrairCodigoProduto(valor) {
  const id = decodeURIComponent(String(valor ?? "").trim());
  const rotaCurta = id.match(/^oferta-(.+)$/i);
  if (rotaCurta) return rotaCurta[1];
  const sufixoOferta = id.match(/(?:^|-)((?:oferta-[a-f0-9]{10}|awin_of_[a-f0-9]{10}))$/i);
  if (sufixoOferta) return sufixoOferta[1];
  if (/^awin-\d+$/i.test(id)) return id.slice(5);
  if (/^(?:awin|shopee|amazon|mercadolivre|mercado-livre|meli|ml|magalu|supabase|manual)-/i.test(id)) return id;
  const posicao = id.lastIndexOf("-");
  return posicao >= 0 ? id.slice(posicao + 1) : id;
}

export function candidatosIdProduto(codigo) {
  const valor = String(codigo ?? "").trim();
  if (!valor) return [];
  if (/^oferta-([a-f0-9]{10})$/i.test(valor)) return [valor, "awin_of_" + valor.slice(7)];
  if (/^awin_of_([a-f0-9]{10})$/i.test(valor)) return [valor, "oferta-" + valor.slice(8)];
  if (/^awin-\d+$/i.test(valor)) return [valor, valor.slice(5)];

  // Rotas públicas com UUID compacto: reconstrói o UUID antes das chaves externas.
  const rotaOferta = valor.match(/^oferta-([mxshaw])([0-9a-f]{32})$/i);
  const codigoNormalizado = rotaOferta ? rotaOferta[1] + rotaOferta[2] : valor;
  const prefixo = codigoNormalizado[0]?.toLowerCase();
  const id = codigoNormalizado.slice(1);
  const uuidCompacto = /^[0-9a-f]{32}$/i.test(id);
  const uuid = uuidCompacto
    ? id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5").toLowerCase()
    : "";

  if (uuid && prefixo === "x") return [uuid, codigoNormalizado];
  if (/^(?:awin|shopee|amazon|mercadolivre|mercado-livre|meli|ml|magalu|supabase|manual)-/i.test(codigoNormalizado)) return [codigoNormalizado];
  if (/^\d+$/.test(codigoNormalizado)) return ["awin-" + codigoNormalizado, codigoNormalizado];

  // O prefixo s historicamente usa UUID com hífens nas chaves externas.
  const idExterno = uuid && prefixo === "s" ? uuid : id;
  const redes = { s: ["supabase-", "manual-"], h: ["shopee-"], a: ["amazon-"], m: ["mercadolivre-", "magalu-", "mercado-livre-", "meli-", "ml-"], w: ["awin-"] };
  const candidatos = [...(redes[prefixo] || []).map(prefix => prefix + idExterno), idExterno];
  return uuid ? [uuid, ...candidatos] : candidatos;
}

export function extractProductCode(input) {
  const raw = String(input ?? "").trim();
  if (!raw) return "";
  let value = raw;
  try {
    if (/^https?:\/\//i.test(raw)) value = raw.replace(/^https?:\/\/[^/]+/i, "");
    value = decodeURIComponent(value);
  } catch {
    return "";
  }
  value = value.split(/[?#]/, 1)[0].replace(/^\/+|\/+$/g, "");
  if (value.startsWith("p/")) value = value.slice(2);
  if (value.startsWith("cupom-")) return value;
  return extrairCodigoProduto(value);
}

export function buildShortShareUrl(product, options = {}) {
  const productBase = String(options.productBase || SHARE_BASE).replace(/\/+$/, "");
  const rawId = String(
    product?.coupon_id ??
    product?.id ??
    product?.product_id ??
    product?.produto_id_externo ??
    ""
  ).trim();
  const codigoInformado = String(product?.codigo ?? "").trim();
  const isCupom = /^cupom-/i.test(rawId)
    || /^cupom-/i.test(codigoInformado)
    || product?.tipo === "cupom"
    || product?.type === "coupon";

  const codigoCupom = isCupom
    ? (/^cupom-/i.test(rawId) ? rawId
      : /^cupom-/i.test(codigoInformado) ? codigoInformado
      : "cupom-" + rawId)
    : "";

  // Cupons mantêm a rota curta legada. Ofertas curadas usam o código público
  // diretamente, sem slug, para compartilhar URLs estáveis e compactas.
  if (codigoCupom) return productBase + "/p/" + encodeURIComponent(codigoCupom);
  const codigo = gerarCodigoProduto(product);
  if (!codigo) return productBase + "/";
  const idCurto = /^oferta-/i.test(codigo) ? codigo.toLowerCase() : "oferta-" + codigo;
  return productBase + "/p/" + idCurto;
}

if (typeof window !== "undefined") {
  window.gerarUrlProduto = gerarUrlProduto;
  window.extractProductCode = extractProductCode;
  window.buildShortShareUrl = buildShortShareUrl;
}
