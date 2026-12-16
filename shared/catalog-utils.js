(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.DEABCatalogUtils = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  function sanitizarNomeLoja(valor, link = "") {
    const bruto = String(valor ?? "");
    const contexto = bruto + " " + String(link || "");
    if (/magazinevoce\.com\.br|magazineluiza\.com\.br|divulgador\.magalu\.com|maga\.lu|magalu\.vc|magazineadbertolani|\bmagalu\b|\bmagazine\s+luiza\b/i.test(contexto)) return "Magazine Luiza";
    const nome = bruto.replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
    if (!nome || nome.length > 50 || !/^[A-ZÀ-ÖØ-Þ0-9]/.test(nome)) return "";
    if (/[.!?;:\n\r]/.test(nome)) return "";
    if (/\b(acabamento|reforcad[oa]|apelo decorativo|ideal para|perfeito para|indicado para|possui|inclui|cont[eé]m|fabricado|feito em|design moderno|alta qualidade|dur[aá]vel|resistente|funcionalidade|especifica[cç][oõ]es)\b/i.test(nome)) return "";
    if (nome.split(/\s+/).length > 6) return "";
    return nome;
  }
  function descricaoComercial({ loja, anunciante, categoria, link } = {}) {
    const nomeLoja = sanitizarNomeLoja(loja || anunciante, link) || "loja parceira";
    const nomeCategoria = String(categoria || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() || "produtos";
    return "Oferta verificada na loja oficial " + nomeLoja + " (categoria " + nomeCategoria + "). Confira especificações completas, disponibilidade e condições de entrega diretamente no site parceiro.";
  }
  function mapearDescricaoProduto(produto = {}) {
    const descricao = String(produto.descricao || produto.detalhes || produto.description || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    return descricao || descricaoComercial({ loja: produto.anunciante || produto.loja, categoria: produto.categoria, link: [produto.rede, produto.link_afiliado, produto.url_destino].filter(Boolean).join(" ") });
  }
  function parsearPreco(valor) {
    if (typeof valor === "number") return Number.isFinite(valor) ? valor : 0;
    let texto = String(valor ?? "").trim().replace(/[^0-9,.-]/g, "");
    if (!texto || !/\d/.test(texto)) return 0;
    if (texto.includes(",") && texto.includes(".")) texto = texto.lastIndexOf(",") > texto.lastIndexOf(".") ? texto.replace(/\./g, "").replace(",", ".") : texto.replace(/,/g, "");
    else if (texto.includes(",")) texto = texto.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(?:\.\d{3})+$/.test(texto)) texto = texto.replace(/\./g, "");
    const numero = Number(texto);
    return Number.isFinite(numero) && numero > 0 ? numero : 0;
  }
  function obterPrecoValido(produto = {}) {
    for (const chave of ["preco_atual", "preco", "price", "search_price", "preco_promocional"]) {
      const valor = parsearPreco(produto[chave]);
      if (valor > 0) return valor;
    }
    return 0;
  }
  function isVitrineOuCupomCategoria(produto = {}) {
    const tipo = String(produto.tipo_oferta || produto.tipo || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[_-]+/g, " ");
    const badge = String(produto.badge || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[_-]+/g, " ");
    const url = String(produto.link_afiliado || produto.url_destino || produto.link || "");
    let caminho = "";
    try { const destino = new URL(url), final = destino.searchParams.get("ued"); caminho = final ? new URL(final).pathname : destino.pathname; } catch {}
    const marcado = produto.vitrine_promocional === true || produto.is_vitrine_promocional === true
      || produto.cupom_categoria === true || produto.is_cupom_categoria === true
      || /vitrine|cupom\s*(de\s*)?categoria/.test(tipo + " " + badge);
    const rotaPromocional = !/\/produto\//i.test(caminho) && /\/(?:ofertas?|promoc(?:ao|oes)|cupons?)(?:\/|$)/i.test(caminho);
    return marcado || rotaPromocional;
  }
  const MARCAS_CONHECIDAS = ["Xiaomi","Samsung","Motorola","Apple","LG","Electrolux","Brastemp","Consul","Tramontina","Nintendo","Acer","Lenovo","Malwee","Elgin","Stanley","KaBuM!","Philips","JBL","Sony","Asus","Dell","HP","Positivo","TCL","Hisense","Midea","Britânia","Mondial","Oster","WAP","Logitech","Kingston","Intelbras","Canon","Epson","Panasonic","Arno","Philco","Nike","Adidas","Puma","Oster","Tramontina","Nespresso","Dolce Gusto","Natura","O Boticário","C&A","Petz","Cobasi","Pichau","Terabyte"];
  function inferirMarca(...valores) {
    const normalizar = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const texto = " " + normalizar(valores.join(" ")) + " ";
    for (const marca of MARCAS_CONHECIDAS) {
      const termo = normalizar(marca);
      if (termo && texto.includes(" " + termo + " ")) return marca;
    }
    return "";
  }
  function normalizarTextoMarca(value) {
    return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }
  function normalizarMarcaProduto(produto = {}) {
    const atual = String(produto.marca || "").trim(), loja = String(produto.anunciante || produto.loja || "").trim();
    const generica = !atual || /^(?:marca|diversos|sortidos|sem marca|generico|genérico|outros|unknown|n\/a)$/i.test(atual)
      || (loja && normalizarTextoMarca(atual) === normalizarTextoMarca(loja));
    if (!generica) return atual;
    return inferirMarca(produto.titulo, produto.descricao, produto.detalhes, produto.description) || "";
  }
  function produtoPodeSerExibido(produto = {}) {
    return obterPrecoValido(produto) > 0 || isVitrineOuCupomCategoria(produto);
  }
  function isProdutoIndividual(produto = {}) {
    const tipo = String(produto.tipo_oferta || produto.tipo || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const badge = String(produto.badge || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (obterPrecoValido(produto) <= 0) return false;
    if (/vitrine|promocao geral|aviso_categoria|cupom categoria/.test(tipo + " " + badge)) return false;
    return !isVitrineOuCupomCategoria(produto);
  }
  function isLogoGenericaDEAB(value) {
    const raw = String(value || "").trim();
    if (!raw) return false;
    if (/^\/logo\.png(?:[?#].*)?$/i.test(raw)) return true;
    try {
      const url = new URL(raw, "https://ofertasincriveis.deab.com.br");
      return /^(?:ofertasincriveis\.)?deab\.com\.br$/i.test(url.hostname) && /(?:^|\/)logo\.png$/i.test(url.pathname);
    } catch { return false; }
  }
  function imagemProdutoValida(value) {
    const raw = String(value || "").trim();
    if (!raw || isLogoGenericaDEAB(raw) || /\.svg(?:$|[?#])|\.ico(?:$|[?#])|google\.com\/s2\/favicons|favicon(?!v2)|(?:^|[\/_-])(?:16|24|32|48|64|96|128)x(?:16|24|32|48|64|96|128)(?:[\/_?.-]|$)|(?:^|[?&])(?:sz|size|width|height|w|h)=(?:[1-9]?[0-9]|1[0-7][0-9])(?:&|$)/i.test(raw)) return false;
    if (raw.startsWith("/") && !raw.startsWith("//")) return true;
    try {
      const url = new URL(raw);
      return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
    } catch { return false; }
  }
  function imagemPrincipalProduto(produto = {}) {
    const origem = normalizarTextoMarca(produto.imagem_origem || produto.imagem_tipo || produto.image_origin || "");
    if (/logo(?:_anunciante|_deab)?|brand/.test(origem)) return "";
    const raw = produto.imagem_url || produto.imagem || produto.image_url || produto.image || "";
    return imagemProdutoValida(raw) ? String(raw).trim() : "";
  }
  function dominioLogoAnunciante(produto = {}) {
    const contexto = (String(produto.marca || "") + " " + String(produto.anunciante || produto.loja || "") + " " + String(produto.titulo || produto.nome || "")).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const marcas = [
      [/\bstanley\b/, "stanley1913.com.br"], [/\bmalwee\b/, "malwee.com.br"], [/\bgazin\b/, "gazin.com.br"],
      [/\bcamisaria\s+colombo\b/, "camisariacolombo.com.br"], [/\blojas\s+colombo\b/, "colombo.com.br"], [/\bbritania\b/, "britania.com.br"],
      [/\bcarrefour\b/, "carrefour.com.br"], [/\bkabum\b/, "kabum.com.br"],
      [/\bbelezana\s?web\b|\bbeleza na web\b/, "belezanaweb.com.br"],
      [/\bxiaomi\b|\bmi\s?brasil\b|\bredmi\b|\bpoco\b/, "mi.com"], [/\bcolumbia\b/, "columbiasportswear.com.br"],
      [/\bfast\s?shop\b/, "fastshop.com.br"], [/\bsamsung\b/, "samsung.com"],
      [/\bmotorola\b/, "motorola.com.br"], [/\blg\b/, "lg.com"],
      [/\belectrolux\b/, "electrolux.com.br"], [/\bconsul\b/, "consul.com.br"],
      [/\bbrastemp\b/, "brastemp.com.br"], [/\bapple\b/, "apple.com"],
      [/\btramontina\b/, "tramontina.com.br"], [/\bnintendo\b/, "nintendo.com"],
      [/\bacer\b/, "acer.com"], [/\blenovo\b/, "lenovo.com"], [/\belgin\b/, "elgin.com.br"],
      [/\bphilips\b/, "philips.com"], [/\bjbl\b/, "jbl.com"], [/\bsony\b/, "sony.com.br"],
      [/\bamazon\b/, "amazon.com.br"], [/\bmagazine\s?luiza\b|\bmagalu\b/, "magazineluiza.com.br"],
      [/\bmercado\s?livre\b/, "mercadolivre.com.br"], [/\bshopee\b/, "shopee.com.br"]
    ];
    const match = marcas.find(([pattern]) => pattern.test(contexto));
    if (match) return match[1];
    const rawUrl = String(produto.url_loja || produto.url_original || produto.link_afiliado || produto.url_destino || "");
    try {
      const parsed = new URL(rawUrl);
      const destino = parsed.searchParams.get("ued");
      if (/^(?:www\.)?awin1?\.com$/i.test(parsed.hostname) && destino) {
        const hostDestino = new URL(destino).hostname.toLowerCase().replace(/^www\./, "");
        if (hostDestino) return hostDestino;
      }
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      if (host && !/(?:awin1?\.com|tidd\.ly|lmdee\.link|bit\.ly|amzn\.to|t\.me|telegram\.me|oi\.deab\.com\.br)/i.test(host)) return host;
    } catch {}
    return "";
  }
  function logoDiretoMarcaProduto(produto = {}) {
    const domain = dominioLogoAnunciante(produto);
    if (domain === "magazineluiza.com.br") return "https://companieslogo.com/img/orig/MGLU3.SA-1213db92.png?t=1720244492";
    if (domain === "stanley1913.com.br") return "https://www.stanley1913.com/cdn/shop/files/Stanley_Horizontal_x320_b3ec2ef4-fa76-454a-b900-c4055137902d.webp?height=628&pad_color=fff&v=1706751331&width=1200";
    return "";
  }
  function logoFaviconMarcaProduto(produto = {}) {
    const domain = dominioLogoAnunciante(produto);
    return domain ? "https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://" + domain + "&size=256" : "";
  }
  function logoFallbackMarcaProduto(produto = {}) {
    return logoDiretoMarcaProduto(produto) || logoFaviconMarcaProduto(produto);
  }
  function logoFallbacksProduto(produto = {}) {
    const origem = normalizarTextoMarca(produto.imagem_origem || produto.imagem_tipo || produto.image_origin || "");
    const logoSalva = /logo[_ -]?anunciante|brand/.test(origem) ? (produto.imagem_url || produto.imagem || "") : "";
    const explicitRaw = String(produto.logo_anunciante_url || logoSalva || produto.logo_url || "").trim();
    const explicit = !isLogoGenericaDEAB(explicitRaw) && imagemProdutoValida(explicitRaw) ? explicitRaw : "";
    const dominio = dominioLogoAnunciante(produto);
    const logoDireto = logoDiretoMarcaProduto(produto);
    const favicon = dominio === "stanley1913.com.br" ? "" : logoFaviconMarcaProduto(produto);
    return [explicit, logoDireto, favicon, "https://ofertasincriveis.deab.com.br/logo.png"]
      .filter((value, index, list) => value && list.indexOf(value) === index);
  }
  function logoFallbackProduto(produto = {}) {
    return logoFallbacksProduto(produto)[0] || "https://ofertasincriveis.deab.com.br/logo.png";
  }
  function deduplicarProdutosCatalogo(produtos = []) {
    const resultado = [], indices = new Map();
    const chaves = (produto) => {
      const origem = String(produto.origem_chave || "").trim().toLowerCase();
      let destino = "";
      try {
        const url = new URL(String(produto.link_afiliado || produto.url_destino || produto.link || ""));
        url.hash = ""; url.hostname = url.hostname.toLowerCase();
        url.pathname = url.pathname.replace(/\/+$/, "") || "/";
        destino = url.toString();
      } catch {}
      return [origem && "origem:" + origem, destino && "url:" + destino, produto.id && "id:" + String(produto.id)].filter(Boolean);
    };
    produtos.forEach((produto) => {
      const keys = chaves(produto);
      const existingIndex = keys.map((key) => indices.get(key)).find((index) => index !== undefined);
      if (existingIndex !== undefined) {
        const current = resultado[existingIndex];
        resultado[existingIndex] = { ...produto, ...current,
          descricao: String(current.descricao || current.detalhes || produto.descricao || produto.detalhes || "").trim(),
          detalhes: current.detalhes || produto.detalhes || null,
          imagem_url: current.imagem_url || current.imagem || produto.imagem_url || produto.imagem || null,
          link_afiliado: current.link_afiliado || current.link || produto.link_afiliado || produto.link || null,
          preco_atual: current.preco_atual ?? produto.preco_atual ?? null,
          preco_original: current.preco_original ?? produto.preco_original ?? null };
        keys.forEach((key) => indices.set(key, existingIndex));
        chaves(resultado[existingIndex]).forEach((key) => indices.set(key, existingIndex));
        return;
      }
      const index = resultado.push({ ...produto, descricao: String(produto.descricao || produto.detalhes || "").trim() }) - 1;
      keys.forEach((key) => indices.set(key, index));
    });
    return resultado;
  }
  function lerLojaDaUrl(search = "") {
    try { return new URLSearchParams(search).get("loja") || ""; } catch { return ""; }
  }
  function urlComFiltroLoja(urlValue, loja) {
    const url = new URL(urlValue);
    if (String(loja || "").trim()) url.searchParams.set("loja", String(loja).trim());
    else url.searchParams.delete("loja");
    return url.toString();
  }
  return { sanitizarNomeLoja, descricaoComercial, mapearDescricaoProduto, parsearPreco, obterPrecoValido, isVitrineOuCupomCategoria, isProdutoIndividual, imagemProdutoValida, imagemPrincipalProduto, logoFallbackProduto, logoDiretoMarcaProduto, logoFallbackMarcaProduto, logoFallbacksProduto, inferirMarca, normalizarMarcaProduto, produtoPodeSerExibido, deduplicarProdutosCatalogo, lerLojaDaUrl, urlComFiltroLoja };
});
