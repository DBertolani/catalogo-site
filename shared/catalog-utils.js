(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.DEABCatalogUtils = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  function normalizarChaveLoja(valor, link = "") {
    const nome = sanitizarNomeLoja(valor, link) || String(valor ?? "");
    const chave = nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (/^(?:magalu|magazineluiza|magazineluizaoficial)$/.test(chave)) return "magazineluiza";
    return chave;
  }
  function sanitizarNomeLoja(valor, link = "") {
    const bruto = String(valor ?? "");
    const contexto = bruto + " " + String(link || "");
    if (/magazinevoce\.com\.br|magazineluiza\.com\.br|divulgador\.magalu\.com|maga\.lu|magalu\.vc|magazineadbertolani|\bmagalu\b|\bmagazine\s+luiza\b/i.test(contexto)) return "Magazine Luiza";
    const nome = bruto.replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
    if (/^(?:deab|loja parceira|parceiro|lomadee|awin|rede afiliada|nao informado|não informado)$/i.test(nome)) return "";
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
  const MARCAS_CONHECIDAS = ["Xiaomi","Samsung","Motorola","Apple","LG","Electrolux","Brastemp","Consul","Tramontina","Nintendo","Acer","Lenovo","Malwee","Elgin","Stanley","KaBuM!","Philips","JBL","Sony","Asus","Dell","HP","Positivo","TCL","Hisense","Midea","Britânia","Mondial","Oster","WAP","Logitech","Kingston","Intelbras","Canon","Epson","Panasonic","Arno","Philco","Nike","Adidas","Puma","Oster","Tramontina","Nespresso","Dolce Gusto","Natura","O Boticário","C&A","Petz","Cobasi","Pichau","Terabyte","Kappesberg","Mobly","Gazin"];
  function inferirMarca(...valores) {
    const normalizar = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const texto = " " + normalizar(valores.join(" ")) + " ";
    if (/\b(redmi|poco)\b/.test(texto)) return "Xiaomi";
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
  function ofertaExpirada(oferta = {}, agora = Date.now()) {
    const operacional = oferta.expira_em ? Date.parse(oferta.expira_em) : NaN;
    if (Number.isFinite(operacional) && operacional <= agora) return true;
    if (oferta.validade_ate) {
      const civil = Date.parse(String(oferta.validade_ate).slice(0, 10) + "T23:59:59.999-03:00");
      if (Number.isFinite(civil) && civil <= agora) return true;
    }
    return false;
  }
  function textoValidadeOferta(oferta = {}) {
    if (oferta.validade_ate) {
      const data = new Date(String(oferta.validade_ate).slice(0, 10) + "T12:00:00-03:00");
      return "Válido até " + new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric"
      }).format(data);
    }
    if (oferta.expira_em) {
      const partes = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23"
      }).formatToParts(new Date(oferta.expira_em));
      const valor = tipo => partes.find(parte => parte.type === tipo)?.value || "";
      return "Oferta até " + valor("day") + "/" + valor("month") + " às " + valor("hour") + ":" + valor("minute");
    }
    return "Oferta por tempo limitado";
  }
  function ordenarOfertasVitrine(ofertas = [], obterPrioridade = () => 0) {
    const lista = Array.isArray(ofertas) ? ofertas : [];
    const porPrioridade = (a, b) => Number(obterPrioridade(b) || 0) - Number(obterPrioridade(a) || 0);
    const fixadas = lista.filter(item => item?.fixar_topo === true)
      .sort((a, b) => Number(a.ordem_manual || 100) - Number(b.ordem_manual || 100));
    const produtos = lista.filter(item => item?.fixar_topo !== true
      && item?.origemPromocional !== true && Number(item?.preco_atual) > 0).sort(porPrioridade);
    const vitrines = lista.filter(item => item?.fixar_topo !== true
      && (item?.origemPromocional === true || !(Number(item?.preco_atual) > 0))).sort(porPrioridade);
    return [...fixadas, ...produtos, ...vitrines];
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
  function isMonogramaMagalu(value) {
    const raw = String(value || "").trim();
    if (!raw) return false;
    try {
      const url = new URL(raw);
      return /(?:^|\.)companieslogo\.com$/i.test(url.hostname)
        && /MGLU3(?:[._-]|$)/i.test(url.pathname + url.search);
    } catch {
      return /companieslogo\.com\/.*MGLU3(?:[._-]|$)/i.test(raw);
    }
  }
  function imagemProdutoValida(value) {
    const raw = String(value || "").trim();
    if (!raw || isLogoGenericaDEAB(raw) || /\.svg(?:$|[?#])|\.ico(?:$|[?#])|google\.com\/s2\/favicons|t3\.gstatic\.com\/faviconV2|favicon(?!v2)|(?:^|[\/_-])(?:16|24|32|48|64|96|128)x(?:16|24|32|48|64|96|128)(?:[\/_?.-]|$)|(?:^|[?&])(?:sz|size|width|height|w|h)=(?:[1-9]?[0-9]|1[0-7][0-9])(?:&|$)/i.test(raw)) return false;
    if (raw.startsWith("/") && !raw.startsWith("//")) return true;
    try {
      const url = new URL(raw);
      return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
    } catch { return false; }
  }
  function tituloPromocaoImagem(produto = {}) {
    return String(produto.nome_promocao || produto.titulo_promocao || produto.promotion_name || produto.campaign_name || produto.nome_oferta || produto.offer_title || produto.titulo_campanha || "").trim();
  }
  function tituloBuscaImagemProduto(produto = {}) {
    return tituloPromocaoImagem(produto) || String(produto.titulo_produto || produto.product_title || produto.nome_produto || produto.product_name || produto.titulo || produto.title || produto.grupo_produto || produto.tipo_produto || produto.product_type || produto.categoria || produto.category || "").trim();
  }
  function imagemPrincipalProduto(produto = {}) {
    const origem = normalizarTextoMarca(produto.imagem_origem || produto.imagem_tipo || produto.image_origin || "");
    if (/logo(?:_anunciante|_deab)?|brand/.test(origem)) return "";
    const promotional = [produto.banner_promocao_url, produto.imagem_promocao_url, produto.promotion_image_url, produto.banner_url, produto.imagem_banner, produto.imagem_campanha].find(imagemProdutoValida);
    if (promotional) return String(promotional).trim();
    const raw = produto.imagem_url || produto.imagem || produto.image_url || produto.image || "";
    return imagemProdutoValida(raw) ? String(raw).trim() : "";
  }
  function dominioLogoAnunciante(produto = {}) {
    const primary = normalizarTextoMarca([produto.anunciante,produto.nome_anunciante,produto.advertiser_name,produto.anunciante_lomadee,produto.merchant_name,produto.nome_loja,produto.store_name,produto.loja].join(" "));
    const secondary = normalizarTextoMarca([produto.marca,tituloPromocaoImagem(produto),produto.titulo_produto,produto.product_title,produto.nome_produto,produto.titulo,produto.nome].join(" "));
    const marcas = [
      [/\bstanley\b/, "stanley1913.com.br"], [/\bmalwee\b/, "malwee.com.br"], [/\bgazin\b/, "gazin.com.br"],
      [/\bcamisaria\s+colombo\b/, "camisariacolombo.com.br"], [/\blojas\s+colombo\b/, "colombo.com.br"],
      [/\bkappesberg\b/, "kappesberg.com"], [/\bmobly\b/, "mobly.com.br"], [/\bbritania\b/, "britania.com.br"],
      [/\bcarrefour\b/, "carrefour.com.br"], [/\bkabum\b/, "kabum.com.br"], [/\bbelezana\s?web\b|\bbeleza na web\b/, "belezanaweb.com.br"],
      [/\bxiaomi\b|\bmi\s?brasil\b|\bredmi\b|\bpoco\b/, "mi.com"], [/\bcolumbia\b/, "columbiasportswear.com.br"],
      [/\bfast\s?shop\b/, "fastshop.com.br"], [/\bsamsung\b/, "samsung.com"], [/\bmotorola\b/, "motorola.com.br"], [/\blg\b/, "lg.com"],
      [/\belectrolux\b/, "electrolux.com.br"], [/\bconsul\b/, "consul.com.br"], [/\bbrastemp\b/, "brastemp.com.br"], [/\bapple\b/, "apple.com"],
      [/\btramontina\b/, "tramontina.com.br"], [/\bnintendo\b/, "nintendo.com"], [/\bacer\b/, "acer.com"], [/\blenovo\b/, "lenovo.com"],
      [/\belgin\b/, "elgin.com.br"], [/\bphilips\b/, "philips.com"], [/\bjbl\b/, "jbl.com"], [/\bsony\b/, "sony.com.br"],
      [/\bamazon\b/, "amazon.com.br"], [/\bmagazine\s?luiza\b|\bmagalu\b/, "magazineluiza.com.br"],
      [/\bmercado\s?livre\b/, "mercadolivre.com.br"], [/\bshopee\b/, "shopee.com.br"]
    ];
    const match = marcas.find(([p]) => p.test(primary)) || marcas.find(([p]) => p.test(secondary));
    if (match) return match[1];
    const rawUrl = String(produto.url_loja || produto.url_original || produto.url_destino || produto.url_afiliado || produto.link_afiliado || "");
    try {
      const parsed = new URL(rawUrl), tracked = parsed.searchParams.get("ued") || parsed.searchParams.get("url") || parsed.searchParams.get("url_destino");
      if (/^(?:www\.)?awin1?\.com$/i.test(parsed.hostname) && tracked) return new URL(tracked).hostname.toLowerCase().replace(/^www\./, "");
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      if (host && !/(?:awin1?\.com|lomadee|redir\.lomadee\.com|tidd\.ly|lmdee\.link|bit\.ly|amzn\.to|t\.me|telegram\.me|oi\.deab\.com\.br)/i.test(host)) return host;
    } catch {}
    return "";
  }
  function logoDiretoMarcaProduto(produto = {}) {
    const domain = dominioLogoAnunciante(produto);
    const logos = {
      "magazineluiza.com.br": "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical_fundo_claro_b8389d7363.png?w=384&q=75",
      "stanley1913.com.br": "https://www.stanley1913.com/cdn/shop/files/Stanley_Horizontal_x320_b3ec2ef4-fa76-454a-b900-c4055137902d.webp?height=628&pad_color=fff&v=1706751331&width=1200",
      "kappesberg.com": "https://kappesberg.vtexassets.com/assets/vtex.file-manager-graphql/images/fd7a12cf-2a46-4690-9ed3-c9a2eb8d1ba3___6e6ebdc7efc1144ec128539950638d20.png",
      "mobly.com.br": "https://logodownload.org/wp-content/uploads/2020/02/mobly-logo.png",
      "gazin.com.br": "https://www.lomadee.com.br/_next/image?q=75&url=https%3A%2F%2Fcdn.lomadee.com.br%2Flogos%2Fbb109aaa-cf69-45ba-8d0f-c3feb6fe8997%2Flogo&w=512",
      "britania.com.br": "https://logodownload.org/wp-content/uploads/2017/04/britania-logo.png",
      "mi.com": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ae/Xiaomi_logo_%282021-%29.svg/512px-Xiaomi_logo_%282021-%29.svg.png"
    };
    return logos[domain] || "";
  }
  function logoFaviconMarcaProduto(produto = {}) {
    const domain = dominioLogoAnunciante(produto);
    return domain ? "https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://" + domain + "&size=256" : "";
  }
  function logoFallbackMarcaProduto(produto = {}) { return logoDiretoMarcaProduto(produto) || logoFaviconMarcaProduto(produto); }
  const LOCAL_STORE_LOGO_SLUGS = Object.freeze({
  "kabum": "kabum",
  "kabum br": "kabum",
  "fastshop": "fastshop",
  "fast shop": "fastshop",
  "fastshop br": "fastshop",
  "consul": "consul",
  "natura": "natura",
  "boticario": "boticario",
  "o boticario": "boticario",
  "carrefour": "carrefour",
  "dafiti": "dafiti",
  "webcontinental": "webcontinental",
  "madeiramadeira": "madeiramadeira",
  "brastemp": "brastemp",
  "centauro": "centauro",
  "compracerta": "compracerta",
  "compra certa": "compracerta",
  "eudora": "eudora",
  "electrolux": "electrolux",
  "sestini": "sestini",
  "acer": "acer",
  "aliexpress": "aliexpress",
  "ali express": "aliexpress",
  "dufrio": "dufrio",
  "avon": "avon",
  "motorola": "motorola",
  "samsung": "samsung",
  "belezanaweb": "belezanaweb",
  "beleza na web": "belezanaweb",
  "beleza na web br": "belezanaweb",
  "lg": "lg",
  "adidas": "adidas",
  "clovis": "clovis",
  "mobly": "mobly",
  "oui": "oui",
  "stanley": "stanley",
  "stanley br": "stanley",
  "magazine luiza": "magazine-luiza",
  "magalu": "magazine-luiza",
  "magazine luiza br": "magazine-luiza",
  "kappesberg": "kappesberg",
  "xiaomi": "xiaomi",
  "xiaomi br": "xiaomi",
  "mi brasil": "xiaomi",
  "redmi": "xiaomi",
  "poco": "xiaomi",
  "dl comercio e industria de produtos eletronicos lt": "xiaomi",
  "dl comercio e industria de produtos eletronicos ltda": "xiaomi",
  "gazin": "gazin",
  "gazin br": "gazin",
  "britania": "britania",
  "britania br": "britania",
  "camisaria colombo": "camisaria-colombo",
  "colombo": "camisaria-colombo",
  "camisaria colombo br": "camisaria-colombo",
  "malwee": "malwee",
  "malwee br": "malwee",
  "fator 5": "fator-5",
  "concordia informatica": "concordia-informatica",
  "pcyes": "pcyes",
  "shopee": "shopee",
  "livrarias curitiba": "livrarias-curitiba",
  "biovittare": "biovittare",
  "brinox": "brinox",
  "mundo vem": "mundo-vem",
  "up kids": "up-kids",
  "ferramentas kennedy": "ferramentas-kennedy",
  "desconto aqui": "desconto-aqui",
  "nobelpack": "nobelpack",
  "mais mu": "mais-mu",
  "friopecas": "friopecas",
  "webfones": "webfones"
});
  function logoLocalMarcaProduto(produto = {}) {
    const names = [produto.anunciante, produto.nome_anunciante, produto.advertiser_name,
      produto.merchant_name, produto.nome_loja, produto.store_name, produto.loja,
      produto.lojaParceira, produto.marca].filter(Boolean);
    for (const name of names) {
      const key = String(name).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const slug = LOCAL_STORE_LOGO_SLUGS[key] || LOCAL_STORE_LOGO_SLUGS[key.replace(/\s+br$/, "")];
      if (slug) return "https://ofertasincriveis.deab.com.br/assets/img/logos-og/" + slug + "-og.png?v=1";
    }
    return "";
  }
  function logoFallbacksProduto(produto = {}) {
    const origem = normalizarTextoMarca(produto.imagem_origem || produto.imagem_tipo || produto.image_origin || "");
    const logoSalva = /logo[_ -]?anunciante|brand/.test(origem) ? (produto.imagem_url || produto.imagem || "") : "";
    const explicitRaw = String(produto.logo_anunciante_url || logoSalva || produto.logo_url || "").trim();
    const explicit = !isLogoGenericaDEAB(explicitRaw) && !isMonogramaMagalu(explicitRaw) && imagemProdutoValida(explicitRaw) ? explicitRaw : "";
    const logoDireto = logoDiretoMarcaProduto(produto), favicon = logoDireto ? "" : logoFaviconMarcaProduto(produto);
    const logoLocal = logoLocalMarcaProduto(produto);
    return [explicit,logoDireto,favicon,logoLocal,"https://ofertasincriveis.deab.com.br/logo.png"].filter((v,i,a)=>v&&a.indexOf(v)===i);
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
  return { sanitizarNomeLoja, normalizarChaveLoja, descricaoComercial, mapearDescricaoProduto, parsearPreco, obterPrecoValido, isVitrineOuCupomCategoria, isProdutoIndividual, imagemProdutoValida, imagemPrincipalProduto, tituloPromocaoImagem, tituloBuscaImagemProduto, logoFallbackProduto, logoDiretoMarcaProduto, logoFallbackMarcaProduto, logoFallbacksProduto, logoLocalMarcaProduto, inferirMarca, normalizarMarcaProduto, produtoPodeSerExibido, ofertaExpirada, textoValidadeOferta, ordenarOfertasVitrine, deduplicarProdutosCatalogo, lerLojaDaUrl, urlComFiltroLoja };
});
