'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { sanitizarNomeLoja, normalizarMarcaProduto } = require('../shared/catalog-utils.js');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const BLOCKS_DIR = path.join(DATA_DIR, 'blocos');
const BLOCK_SIZE = 1000;
const SITE_SUB_ID = 'site_ofertas';

let CONFIG_MARCAS = { destaque: [], ativo: ['*'], bloqueado: [] };

function normalizarNomeMarca(valor) {
  return semAcentos(String(valor || '').trim()).replace(/\s+/g, ' ');
}

async function carregarConfigMarcas() {
  try {
    const arquivo = path.join(DATA_DIR, 'marcas-config.json');
    const dados = JSON.parse(await fs.readFile(arquivo, 'utf8'));
    CONFIG_MARCAS = {
      destaque: Array.isArray(dados.destaque) ? dados.destaque : [],
      ativo: Array.isArray(dados.ativo) ? dados.ativo : ['*'],
      bloqueado: Array.isArray(dados.bloqueado) ? dados.bloqueado : []
    };
  } catch (erro) {
    if (erro.code !== 'ENOENT') throw new Error('Configuração de marcas inválida: ' + erro.message);
    console.warn('data/marcas-config.json ausente; aplicando catálogo sem bloqueios.');
  }
}

function statusMarca(anunciante) {
  const nome = normalizarNomeMarca(anunciante);
  const bloqueadas = new Set(CONFIG_MARCAS.bloqueado.map(normalizarNomeMarca));
  const destaques = new Set(CONFIG_MARCAS.destaque.map(normalizarNomeMarca));
  const ativas = new Set(CONFIG_MARCAS.ativo.map(normalizarNomeMarca));
  if (bloqueadas.has(nome)) return 'bloqueado';
  if (destaques.has(nome)) return 'destaque';
  if (ativas.has('*') || ativas.has(nome)) return 'ativo';
  return 'ativo';
}

function prioridadeMarca(anunciante) {
  return statusMarca(anunciante) === 'destaque' ? 0 : 1;
}

const TERMOS_ADULTOS = [
  'adulto', 'adultos', 'erotico', 'erotica', 'sex shop', 'sexy',
  'vibrador', 'masturbador', 'protesico', 'lubrificante intimo',
  'gel intimo', 'estimulante sexual', 'camisinha', 'preservativo',
  'lingerie sensual', 'fantasia sensual', 'bdsm', 'fetish'
];

function semAcentos(valor) {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function valorDe(row, campo) {
  const chave = Object.keys(row).find((key) => semAcentos(key.trim()) === semAcentos(campo));
  return chave ? row[chave] : '';
}

function flagAtiva(valor) {
  const normalizado = semAcentos(String(valor ?? '').trim());
  return ['1', 'true', 'yes', 'y', 'sim', 'adult', 'adulto', 'explicit', 'sexual'].includes(normalizado);
}

function isAdulto(item) {
  const camposTexto = [item.titulo, item.categoria, item.anunciante, item.link_afiliado];

  if (camposTexto.some((valor) => {
    const texto = semAcentos(valor);
    return TERMOS_ADULTOS.some((termo) => texto.includes(termo));
  })) {
    return true;
  }

  return Object.entries(item.origem || {}).some(([chave, valor]) => {
    const nome = semAcentos(chave);
    return /(adult|explicit|erotic|sexual|sex.?content|conteudo.?adulto|conteudo.?sexual)/.test(nome)
      && flagAtiva(valor);
  });
}

function detectarDelimitador(texto) {
  let emAspas = false;
  let virgulas = 0;
  let tabs = 0;

  for (let i = 0; i < texto.length; i += 1) {
    const caractere = texto[i];
    if (caractere === '"') {
      if (emAspas && texto[i + 1] === '"') i += 1;
      else emAspas = !emAspas;
    } else if (!emAspas && caractere === '\n') {
      break;
    } else if (!emAspas && caractere === ',') {
      virgulas += 1;
    } else if (!emAspas && caractere === '\t') {
      tabs += 1;
    }
  }

  return tabs > virgulas ? '\t' : ',';
}

function parseDelimited(texto, delimitador) {
  const linhas = [];
  let linha = [];
  let campo = '';
  let emAspas = false;

  for (let i = 0; i <= texto.length; i += 1) {
    const caractere = texto[i];

    if (emAspas) {
      if (caractere === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i += 1;
        } else {
          emAspas = false;
        }
      } else if (caractere !== undefined) {
        campo += caractere;
      }
      continue;
    }

    if (caractere === '"' && campo.length === 0) {
      emAspas = true;
    } else if (caractere === delimitador) {
      linha.push(campo);
      campo = '';
    } else if (caractere === '\n' || caractere === undefined) {
      linha.push(campo.replace(/\r$/, ''));
      if (linha.some((valor) => valor.trim() !== '')) linhas.push(linha);
      linha = [];
      campo = '';
    } else {
      campo += caractere;
    }
  }

  if (!linhas.length) throw new Error('O feed recebido não contém cabeçalho nem registros.');

  const cabecalhos = linhas.shift().map((valor, indice) => {
    const limpo = valor.replace(/^\uFEFF/, '').trim();
    return limpo || ('coluna_' + (indice + 1));
  });

  return linhas.map((valores) => {
    const registro = {};
    cabecalhos.forEach((cabecalho, indice) => {
      registro[cabecalho] = valores[indice] ?? '';
    });
    return registro;
  });
}

function numero(valor) {
  if (valor === null || valor === undefined || String(valor).trim() === '') return null;

  let texto = String(valor).trim().replace(/[^\d,.-]/g, '');
  if (!texto || !/\d/.test(texto)) return null;

  const ultimaVirgula = texto.lastIndexOf(',');
  const ultimoPonto = texto.lastIndexOf('.');

  if (ultimaVirgula !== -1 && ultimoPonto !== -1) {
    const separadorDecimal = ultimaVirgula > ultimoPonto ? ',' : '.';
    texto = separadorDecimal === ','
      ? texto.replace(/\./g, '').replace(',', '.')
      : texto.replace(/,/g, '');
  } else if (ultimaVirgula !== -1) {
    texto = texto.replace(/\./g, '').replace(',', '.');
  } else if ((texto.match(/\./g) || []).length > 1) {
    const partes = texto.split('.');
    const decimal = partes.pop();
    texto = partes.join('') + '.' + decimal;
  }

  const resultado = Number(texto);
  return Number.isFinite(resultado) ? resultado : null;
}

function urlValida(valor) {
  try {
    const url = new URL(String(valor || '').trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function linkComClickref(valor) {
  try {
    const url = new URL(String(valor || '').trim());
    if (!url.searchParams.has('clickref')) url.searchParams.set('clickref', SITE_SUB_ID);
    return url.toString();
  } catch {
    return '';
  }
}


const TAXONOMIA = [
  // Peças e serviços de reposição vêm primeiro para não herdar a categoria do aparelho.
  ["Peças e Acessórios", /\b(garantia estendida|anel de vedacao|placa de potencia|placa eletronica|placa de controle|porca|deslizador|gaveta|prateleira|termostato|termopar|rede eletrica|kit de instalacao|trempe|moldura|dobradica|parafuso|gaxeta|clipe|rolamento|limitador termico|celula de carga|valvula|filtro metalico|refil (original )?(para )?purificador|refil filtro|refil de filtro|sensor de temperatura|resistencia|capacitor|conector|presilha|puxador|direcionador de ar|pe nivelador|alojamento do filtro|bandeja retentora|haste de acionamento|adaptador de torneira|aparador de agua|transformador|protecao traseira|instalacao de (forno|lava loucas|cervejeira)|peca de reposicao|pecas de reposicao)\b/],
  ["Celulares e Smartphones", /\b(smartphone|celular|iphone|galaxy|motorola|xiaomi|redmi|poco|pixel|carregador de parede|carregador veicular|capa para celular|capa de celular|pelicula para celular|pelicula de celular|pelicula)\b/],
  ["Informática e Periféricos", /\b(notebook|laptop|computador|desktop|pc|monitor|mousepad|mouse|teclado|pen drive|hd externo|hd|ssd|memoria ram|placa de video|processador|placa mae|fonte atx|gabinete|impressora|webcam|roteador|repetidor|switch|adaptador wireless|cabo usb|cabo vga|estabilizador|nobreak|base com cooler|suporte para notebook|chromebook|macbook|tablet)\b/],
  ["Games", /\b(console|playstation|ps[345]|xbox|nintendo|controle gamer|joystick|controle de videogame|controle sem fio|controle para xbox|controle para playstation|cadeira gamer|videogame|jogo)\b/],
  ["TV, Áudio e Vídeo", /\b(smart tv|televisao|televisor|televis|soundbar|home theater|caixa de som|fone de ouvido|headset|microfone|toca discos|toca-discos|projetor|headphone)\b/],
  ["Eletrodomésticos", /\b(geladeira|refrigerador|frigobar|cervejeira|lava loucas|maquina de lavar|lavadora|lava e seca|secadora|fogao|cooktop|forno|microondas|micro ondas|coifa|depurador|freezer|adega|ar condicionado|climatizador|ventilador|cafeteira|coffee maker|liquidificador|air fryer|fritadeira eletrica|aspirador|batedeira|purificador|bebedouro|ferro de passar|bi split|tri split)\b/],
  ["Alimentos e Bebidas", /\b(refrigerante|agua mineral|agua com gas|suco|cerveja|vinho|espumante|cafe|cha|arroz|feijao|macarrao|biscoito|torrada|pao|iogurte|manteiga|margarina|acucar|tempero|sardinha|hamburguer|capsula de bebida|capsula de cafe|leite|queijo|azeite|oleo de cozinha|farinha|molho|massa|chocolate|achocolatado|granola|cereal|geleia|conserva|atum|snack|salgadinho|bebida lactea|agua de coco|energetico)\b/],
  ["Bebês e Infantil", /\b(bebe|baby|boti baby|infantil|infantil|fralda infantil|mamadeira|carrinho de bebe|cadeira infantil|berco|chupeta|banheira infantil|cadeirinha|roupa infantil|brinquedo infantil|colonia infantil)\b/],
  ["Beleza e Perfumaria", /\b(perfume|perfumaria|fragrancia|fragrancias|colonia|body splash|body spray|desodorante corporal|desodorante colônia|eau de parfum|eau de toilette|base liquida|base mate|batom|lapis para olhos|mascara de cilios|hidratante|locao|loção|oleo multifuncional|oleo corporal|oleo capilar|serum|maquiagem|make b|gloss labial|balm labial|shampoo|condicionador|creme perfumado|creme acetinado|creme aveludado|creme corporal|creme para maos|mascara capilar|tratamento capilar|hair mist|esmalte|skincare|agua micelar|demaquilante|creme facial|tintura de cabelo|sabonete perfumado)\b/],
  ["Higiene e Cuidados Pessoais", /\b(sabonete|desodorante antitranspirante|antitranspirante|pasta de dente|gel dental|escova de dentes|aparelho de barbear|aparelho para depilar|algodao|papel higienico|absorvente|fralda geriatrica|fio dental|enxaguante bucal|protetor diario|desodorante para pes)\b/],
  ["Limpeza e Lavanderia", /\b(sabao liquido|sabao em po|amaciante|detergente|limpa vidros|cloro|desinfetante|agua sanitaria|esponja|saco para freezer|saco de lixo|multiuso|limpador|alvejante|tira manchas|lava roupas)\b/],
  ["Casa e Decoração", /\b(sofa|mesa|cadeira|cama|colchao|guarda roupa|armario|estante|tapete|cortina|luminaria|decoracao|organizador|panela|frigideira|jogo de pratos|talher|garrafa termica|pote|utensilio de cozinha|toalha|roupa de cama|travesseiro|almofada|quadro|vaso|espelho|lixeira|varal|vela perfumada|aromatizador|difusor de ambiente|casa 214|necessaire)\b/],
  ["Moda e Calçados", /\b(camisa|camiseta|calca|vestido|blusa|jaqueta|casaco|bolsa|carteira|relogio|oculos|cinto|mochila|tenis|sapato|sandalia|chinelo|bota|sapatilha|meia|cueca|calcinha|sutia|pijama|bermuda|shorts|necessaire)\b/],
  ["Esporte e Lazer", /\b(bicicleta|esteira|halter|fitness|academia|camping|barraca|pesca|bola|skate|patins|colchonete|equipamento esportivo|suplemento esportivo)\b/],
  ["Ferramentas e Construção", /\b(furadeira|parafusadeira|serra|chave de impacto|ferramenta|trena|escada|tinta|torneira|chuveiro|martelo|alicate|broca|lixa|compressor|gerador|material de construcao|cimento|argamassa|fechadura)\b/],
  ["Automotivo", /\b(pneu|automotivo|capacete|bateria automotiva|oleo motor|central multimidia|carro|moto|motocicleta|acessorio automotivo|tapete automotivo|som automotivo|limpador automotivo)\b/],
  ["Pet Shop", /\b(racao|pet|cachorro|gato|areia higienica|coleira|brinquedo para caes|brinquedo para gatos|comedouro|bebedouro pet|antipulgas)\b/],
  ["Saúde e Bem-Estar", /\b(termometro|pressao arterial|oximetro|nebulizador|massageador|vitamina|suplemento|bem estar|ortopedico|curativo|primeiros socorros)\b/],
  ["Papelaria e Escritório", /\b(caderno|caneta|lapis|toner|cartucho|papel|grampeador|material escolar|agenda|fichario|pasta arquivo|calculadora|etiqueta)\b/]
];

const CATEGORIAS_PADRAO = TAXONOMIA.map(([categoria]) => categoria);
const ALIASES_CATEGORIA = [
  [/\b(alimento|bebida|mercearia|supermercado|food|grocery)\b/, "Alimentos e Bebidas"],
  [/\b(eletro|eletrodomestico|linha branca|climatizacao)\b/, "Eletrodomésticos"],
  [/\b(peca|pecas|acessorio|acessorios|reparo|reposicao)\b/, "Peças e Acessórios"],
  [/\b(perfumaria|cosmetico|cosmeticos|make|beleza)\b/, "Beleza e Perfumaria"],
  [/\b(higiene|cuidados pessoais|oral care)\b/, "Higiene e Cuidados Pessoais"],
  [/\b(limpeza|lavanderia|home care)\b/, "Limpeza e Lavanderia"],
  [/\b(informatica|computacao|periferico|perifericos|hardware)\b/, "Informática e Periféricos"],
  [/\b(celular|telefonia|smartphone)\b/, "Celulares e Smartphones"],
  [/\b(tv|audio|video|eletronico|eletronicos)\b/, "TV, Áudio e Vídeo"],
  [/\b(game|games|gamer|videogame)\b/, "Games"],
  [/\b(casa|decoracao|moveis|cozinha|utilidades domesticas)\b/, "Casa e Decoração"],
  [/\b(moda|vestuario|calcado|calcados|acessorios de moda)\b/, "Moda e Calçados"],
  [/\b(esporte|lazer|fitness)\b/, "Esporte e Lazer"],
  [/\b(ferramenta|construcao|reforma)\b/, "Ferramentas e Construção"],
  [/\b(auto|automotivo|moto|automoveis)\b/, "Automotivo"],
  [/\b(pet|animal|animais)\b/, "Pet Shop"],
  [/\b(bebe|infantil|brinquedo|brinquedos)\b/, "Bebês e Infantil"],
  [/\b(saude|bem estar|farmacia)\b/, "Saúde e Bem-Estar"],
  [/\b(papelaria|escritorio|material escolar)\b/, "Papelaria e Escritório"]
];

function categorizarProduto(titulo, categoriaFeed) {
  const normalizado = semAcentos(titulo);
  for (const [categoria, palavras] of TAXONOMIA) {
    if (palavras.test(normalizado)) return categoria;
  }

  const original = String(categoriaFeed || '').trim();
  if (original && !/^\d+$/.test(original)) {
    const categoriaNormalizada = semAcentos(original);
    for (const [padrao, categoria] of ALIASES_CATEGORIA) {
      if (padrao.test(categoriaNormalizada)) return categoria;
    }
    const canonica = CATEGORIAS_PADRAO.find((categoria) =>
      categoriaNormalizada.includes(semAcentos(categoria))
    );
    if (canonica) return canonica;
  }
  return 'Outros';
}

const ENTIDADES_HTML = {
  amp: '&', apos: "'", quot: '"', nbsp: ' ', lt: '<', gt: '>',
  copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', cent: '¢',
  ndash: '–', mdash: '—', hellip: '…', bull: '•',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  agrave: 'à', aacute: 'á', acirc: 'â', atilde: 'ã', auml: 'ä', aring: 'å',
  Agrave: 'À', Aacute: 'Á', Acirc: 'Â', Atilde: 'Ã', Auml: 'Ä', Aring: 'Å',
  egrave: 'è', eacute: 'é', ecirc: 'ê', euml: 'ë', Egrave: 'È', Eacute: 'É', Ecirc: 'Ê', Euml: 'Ë',
  igrave: 'ì', iacute: 'í', icirc: 'î', iuml: 'ï', Igrave: 'Ì', Iacute: 'Í', Icirc: 'Î', Iuml: 'Ï',
  ograve: 'ò', oacute: 'ó', ocirc: 'ô', otilde: 'õ', ouml: 'ö', Ograve: 'Ò', Oacute: 'Ó', Ocirc: 'Ô', Otilde: 'Õ', Ouml: 'Ö',
  ugrave: 'ù', uacute: 'ú', ucirc: 'û', uuml: 'ü', Ugrave: 'Ù', Uacute: 'Ú', Ucirc: 'Û', Uuml: 'Ü',
  ccedil: 'ç', Ccedil: 'Ç', ntilde: 'ñ', Ntilde: 'Ñ', szlig: 'ß', yacute: 'ý', yuml: 'ÿ', Yacute: 'Ý',
  ordm: 'º', ordf: 'ª', deg: '°', micro: 'µ', times: '×', divide: '÷'
};

function decodeHtmlEntities(str) {
  return String(str ?? '').replace(/&(#(?:x[0-9a-f]+|[0-9]+)|[a-z][a-z0-9]+);/gi, (entity, code) => {
    if (code[0] === '#') {
      const hexadecimal = /^#x/i.test(code);
      const number = Number.parseInt(code.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
      if (!Number.isFinite(number) || number <= 0 || number > 0x10ffff || (number >= 0xd800 && number <= 0xdfff)) return entity;
      try { return String.fromCodePoint(number); } catch { return entity; }
    }
    return Object.prototype.hasOwnProperty.call(ENTIDADES_HTML, code) ? ENTIDADES_HTML[code] : entity;
  });
}

function limparDescricao(valor) {
  const textoSemTags = String(valor || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/?[^>]+>/g, ' ');
  return decodeHtmlEntities(textoSemTags).replace(/\s+/g, ' ').trim().slice(0, 600);
}
// IDs numéricos da Awin são preservados; demais produtos recebem hash estável de anunciante + SKU/link.
function gerarIdProdutoAwin(row, merchantProductId, awProductId) {
  if (/^\d+$/.test(awProductId)) {
    return 'awin-' + awProductId;
  }

  const merchantId = String(valorDe(row, 'merchant_id') || '').trim();
  const skuOuLink = merchantProductId
    || String(valorDe(row, 'sku') || valorDe(row, 'product_sku') || valorDe(row, 'aw_deep_link') || '').trim();

  // O hash usa apenas dados estáveis do anunciante e do produto, nunca o timestamp do feed.
  const chave = merchantId + '|' + skuOuLink;
  const hash = crypto.createHash('sha256').update(chave, 'utf8').digest('hex').slice(0, 10);
  return 'awin-' + hash;
}

function imagemProdutoReal(row) {
  const colunas = [
    'large_image',
    'merchant_image_url',
    'alternate_image',
    'alternate_image_two',
    'aw_image_url',
    'merchant_thumb_url'
  ];
  const placeholders = /no-image|no_image|noimage|placeholder|image_not_available|not-available|unavailable/i;
  for (const coluna of colunas) {
    const candidata = String(valorDe(row, coluna) || '').trim();
    if (!candidata || placeholders.test(candidata) || !urlValida(candidata)) continue;
    return candidata;
  }
  return '';
}

function limparTituloBusca(titulo) {
  return decodeHtmlEntities(String(titulo || '').trim())
    .split('|', 1)[0]
    .replace(/\([^)]*(?:\)|$)/g, ' ')
    .replace(/\[[^\]]*(?:\]|$)/g, ' ')
    .replace(/\{[^}]*(?:\}|$)/g, ' ')
    .replace(/\s*[-–—]\s*/g, ' ')
    .replace(/\s+\d+(?:[.,]\d+)?\s*(?:ml|l|litros?)\s*$/i, '')
    .replace(/[|()[\]{}]/g, ' ')
    .replace(/[.,;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function linkAfiliadoComBusca(row, titulo) {
  const merchantId = String(valorDe(row, 'merchant_id') || '').trim();
  const deepLinkOriginal = String(valorDe(row, 'aw_deep_link') || '').trim();
  const merchantDeepLink = String(valorDe(row, 'merchant_deep_link') || '').trim();
  let destino = '';
  let urlAfiliada;
  try {
    urlAfiliada = new URL(deepLinkOriginal);
    const ued = urlAfiliada.searchParams.get('ued');
    if (ued) destino = ued;
    else if (merchantDeepLink) destino = merchantDeepLink;
    else destino = deepLinkOriginal;
  } catch {
    destino = merchantDeepLink || deepLinkOriginal;
  }

  let destinoUrl;
  try {
    destinoUrl = new URL(destino);
  } catch {
    return linkComClickref(deepLinkOriginal);
  }
  if (destinoUrl.pathname && destinoUrl.pathname !== '/' && destinoUrl.pathname !== '') {
    return linkComClickref(deepLinkOriginal);
  }

  const termo = limparTituloBusca(titulo);
  if (!termo || !merchantId) return linkComClickref(deepLinkOriginal);
  const dominio = destinoUrl.hostname.toLowerCase().replace(/^www\./, '');
  let busca;
  if (dominio === 'stanley1913.com.br') {
    const encoded = encodeURIComponent(termo);
    busca = new URL('https://www.stanley1913.com.br/');
    busca.pathname = '/' + encoded;
    busca.searchParams.set('_q', termo);
    busca.searchParams.set('map', 'ft');
  } else {
    busca = new URL('/busca?q=' + encodeURIComponent(termo), destinoUrl.origin);
  }

  const tracking = new URL('https://www.awin1.com/cread.php');
  tracking.searchParams.set('awinmid', merchantId);
  tracking.searchParams.set('awinaffid', '750521');
  tracking.searchParams.set('clickref', SITE_SUB_ID);
  tracking.searchParams.set('ued', busca.toString());
  return tracking.toString();
}


function contextoLojaDoFeed(dados) {
  const merchantId = String(dados.merchantId || '').trim();
  const campos = [
    ['aw_deep_link', dados.awDeepLink],
    ['merchant_deep_link', dados.merchantDeepLink],
    ['merchant_website', dados.merchantWebsite],
    ['merchant_url', dados.merchantUrl],
    ['merchant_homepage', dados.merchantHomepage]
  ];
  let destino = '';
  for (const [campo, valorOriginal] of campos) {
    const valor = String(valorOriginal || '').trim();
    if (!valor) continue;
    try {
      const url = new URL(valor);
      if (!['http:', 'https:'].includes(url.protocol)) continue;
      if (/awin1?\.com$/i.test(url.hostname)) {
        const ued = url.searchParams.get('ued');
        if (ued) destino = ued;
        continue;
      }
      if (!destino || (campo === 'aw_deep_link' && url.pathname !== '/')) destino = url.toString();
    } catch {}
  }
  if (!destino && merchantId === '30599') {
    destino = 'https://www.stanley1913.com.br/';
  }
  try {
    const loja = new URL(destino);
    if (!['http:', 'https:'].includes(loja.protocol)) return null;
    return { merchantId, origem: loja.origin, destinoAtual: loja.toString() };
  } catch {
    return null;
  }
}

function normalizarTextoNicho(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

async function carregarConfiguracaoNichoAwin() {
  const publicUrl = String(process.env.NICHO_CONFIG_URL || "").trim();
  if (publicUrl) {
    try {
      const response = await fetch(publicUrl, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
      if (response.ok) {
        const payload = await response.json();
        if (payload?.ok === true && payload.config) {
          console.log("[Nicho] Configuração por anunciante carregada pelo endpoint seguro do Cloudflare.");
          return { config: payload.config, anunciantes: Array.isArray(payload.anunciantes) ? payload.anunciantes : [] };
        }
      }
      console.warn("[Nicho] Endpoint público indisponível (" + response.status + "); tentando credenciais opcionais do Supabase.");
    } catch (error) {
      console.warn("[Nicho] Falha no endpoint público; tentando credenciais opcionais do Supabase: " + error.message);
    }
  }
  const baseUrl = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const serviceKey = String(process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!baseUrl || !serviceKey) {
    console.warn("[Nicho] SUPABASE_URL/SUPABASE_SERVICE_KEY ausentes; coleta Awin preservada sem filtro por nicho.");
    return { config: null, anunciantes: [] };
  }
  const headers = { apikey: serviceKey, Authorization: "Bearer " + serviceKey, Accept: "application/json", "Accept-Profile": "afiliados" };
  const get = async (table, select) => {
    const url = new URL(baseUrl + "/rest/v1/" + table);
    url.searchParams.set("select", select);
    if (table !== "config_filtro_telegram") {
      url.searchParams.set("ativo", "eq.true");
      url.searchParams.set("modo_nicho", "eq.importar_tudo");
    } else url.searchParams.set("id", "eq.1");
    url.searchParams.set("limit", "2000");
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(table + " HTTP " + response.status);
    return response.json();
  };
  try {
    const [configRows, awinRows, lomadeeRows] = await Promise.all([
      get("config_filtro_telegram", "ativo,palavras_permitidas,palavras_bloqueadas"),
      get("anunciantes_awin", "nome,modo_nicho,ativo"),
      get("anunciantes_lomadee", "nome,dominio,modo_nicho,ativo")
    ]);
    return { config: configRows[0] || { ativo: false }, anunciantes: [...awinRows, ...lomadeeRows] };
  } catch (error) {
    console.warn("[Nicho] Não foi possível carregar configurações do Supabase; coleta Awin preservada: " + error.message);
    return { config: null, anunciantes: [] };
  }
}

function produtoPermitidoPeloNicho(produto, settings) {
  if (!settings?.config || settings.config.ativo !== true) return true;
  const texto = normalizarTextoNicho([produto.titulo, produto.marca, produto.anunciante, produto.categoria].join(" "));
  const importarTudo = (settings.anunciantes || []).some(row => {
    if (row.modo_nicho !== "importar_tudo") return false;
    const nome = normalizarTextoNicho(row.nome).replace(/\b(?:br|brasil|loja|store)\b/g, " ").replace(/\s+/g, " ").trim();
    const dominio = normalizarTextoNicho(String(row.dominio || "").split(".")[0]);
    return (nome && texto.includes(nome)) || (dominio && dominio.length > 2 && texto.includes(dominio));
  });
  if (importarTudo) return true;
  const bloqueadas = Array.isArray(settings.config.palavras_bloqueadas) ? settings.config.palavras_bloqueadas : [];
  if (bloqueadas.some(word => normalizarTextoNicho(word) && texto.includes(normalizarTextoNicho(word)))) return false;
  const permitidas = Array.isArray(settings.config.palavras_permitidas) ? settings.config.palavras_permitidas.filter(Boolean) : [];
  return !permitidas.length || permitidas.some(word => texto.includes(normalizarTextoNicho(word)));
}

function normalizarProduto(row, atualizadoEm) {
  const merchantProductId = String(valorDe(row, 'merchant_product_id') || '').trim();
  const awProductId = String(valorDe(row, 'aw_product_id') || '').trim();
  const productId = gerarIdProdutoAwin(row, merchantProductId, awProductId);
  const precoBusca = numero(valorDe(row, 'search_price'));
  const precoAtual = precoBusca && precoBusca > 0 ? precoBusca : numero(valorDe(row, 'store_price'));
  const rrp = numero(valorDe(row, 'rrp_price'));
  const precoOriginal = rrp !== null && precoAtual !== null && rrp > precoAtual ? rrp : null;
  const tituloOriginal = decodeHtmlEntities(String(valorDe(row, 'product_name') || '').trim());
  const link = linkAfiliadoComBusca(row, tituloOriginal);
  const contextoLoja = [link, valorDe(row, 'merchant_website'), valorDe(row, 'merchant_deep_link'), valorDe(row, 'aw_deep_link')].join(' ');
  const anunciante = sanitizarNomeLoja(valorDe(row, 'merchant_name'), contextoLoja);
  if (!anunciante) return null;
  const imagem = imagemProdutoReal(row);

  const produto = {
    id: productId,
    rede: 'awin',
    anunciante,
    titulo: tituloOriginal,
    marca: normalizarMarcaProduto({ marca: decodeHtmlEntities(String(valorDe(row, 'brand_name') || valorDe(row, 'brand') || '').trim()), anunciante, titulo: tituloOriginal, descricao: limparDescricao(valorDe(row, 'description') || valorDe(row, 'product_short_description') || '') }),
    descricao: limparDescricao(valorDe(row, 'description') || valorDe(row, 'product_short_description') || ''),
    categoria: categorizarProduto(String(valorDe(row, 'product_name') || '').trim(), String(valorDe(row, 'category_name') || valorDe(row, 'merchant_category') || '')),
    imagem_url: imagem,
    preco_original: precoOriginal,
    preco_atual: precoAtual,
    desconto_percentual: precoOriginal !== null && precoAtual > 0
      ? Math.round((1 - precoAtual / precoOriginal) * 100)
      : null,
    comissao_estimada: String(valorDe(row, 'commission_group') || '').trim(),
    link_afiliado: link,
    sub_id: SITE_SUB_ID,
    atualizado_em: atualizadoEm
  };

  produto.origem = row;
  const merchantIdEnriquecimento = String(valorDe(row, 'merchant_id') || '').trim();
  const anuncianteEnriquecimento = String(valorDe(row, 'merchant_name') || '').trim();
  if (!produto.imagem_url || merchantIdEnriquecimento === '30599' || /stanley\s*br/i.test(anuncianteEnriquecimento)) {
    Object.defineProperty(produto, '_dadosEnriquecimentoAwin', {
      value: {
        merchantId: merchantIdEnriquecimento,
        awDeepLink: String(valorDe(row, 'aw_deep_link') || '').trim(),
        merchantDeepLink: String(valorDe(row, 'merchant_deep_link') || '').trim(),
        merchantWebsite: String(valorDe(row, 'merchant_website') || '').trim(),
        merchantUrl: String(valorDe(row, 'merchant_url') || '').trim(),
        merchantHomepage: String(valorDe(row, 'merchant_homepage') || '').trim()
      },
      enumerable: false
    });
  }
  if (!/^[a-z0-9-]+$/.test(produto.id)) return null;
  if (!produto.titulo || !produto.link_afiliado || !urlValida(produto.link_afiliado)) return null;
  if (produto.preco_atual === null || produto.preco_atual <= 0) return null;
  if (produto.imagem_url && !imagemValida(produto.imagem_url)) return null;
  const descontoReal = produto.preco_original !== null && produto.preco_original > produto.preco_atual
    ? (1 - produto.preco_atual / produto.preco_original) * 100 : 0;
  if (produto.preco_atual < 15 && descontoReal <= 20) return null;
  if (isAdulto(produto)) return null;

  delete produto.origem;
  return produto;
}


const LIMITE_ENRIQUECIMENTO_IMAGENS = 150;
const PAUSA_ENRIQUECIMENTO_MS = 150;
const TIMEOUT_ENRIQUECIMENTO_MS = 5000;
const USER_AGENT_ENRIQUECIMENTO = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function capacidadesEmMl(texto) {
  const normalizado = semAcentos(texto).replace(/(\d)\s*,\s*(\d)/g, '$1.$2');
  const capacidades = new Set();
  const regex = /(\d+(?:\.\d+)?)\s*(ml|l|litros?)\b/gi;
  let match;
  while ((match = regex.exec(normalizado))) {
    const valor = Number(match[1]);
    if (!Number.isFinite(valor) || valor <= 0) continue;
    capacidades.add(Math.round(match[2].toLowerCase() === 'ml' ? valor : valor * 1000));
  }
  return capacidades;
}

function tokensProduto(texto) {
  const ignorar = new Set(['para', 'com', 'sem', 'por', 'uma', 'the', 'and', 'stanley', 'original']);
  return new Set(semAcentos(texto).match(/[a-z0-9]+/g)?.filter((token) =>
    token.length > 2 && !ignorar.has(token)
  ) || []);
}

function pontuarCorrespondenciaProduto(titulo, textoCandidato) {
  const tokensTitulo = tokensProduto(titulo);
  const tokensCandidato = tokensProduto(textoCandidato);
  let pontos = 0;
  for (const token of tokensTitulo) {
    if (tokensCandidato.has(token)) pontos += 1;
  }
  const capacidadesTitulo = capacidadesEmMl(titulo);
  const capacidadesCandidato = capacidadesEmMl(textoCandidato);
  if (capacidadesTitulo.size) {
    if ([...capacidadesTitulo].some((valor) => capacidadesCandidato.has(valor))) pontos += 10;
    else if (capacidadesCandidato.size) pontos -= 15;
    else pontos -= 2;
  }
  return pontos;
}

function imagemEnriquecidaValida(valor, origem) {
  const texto = String(valor || '').trim();
  if (!texto || /no-image|no_image|noimage|placeholder|image_not_available|not-available|unavailable|logo|sprite|icon/i.test(texto)) return '';
  try {
    const url = new URL(texto, origem);
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : '';
  } catch {
    return '';
  }
}

function urlProdutoDaLoja(valor, origem) {
  try {
    const url = new URL(String(valor || '').trim(), origem);
    const hostOrigem = new URL(origem).hostname.toLowerCase().replace(/^www\./, '');
    const hostProduto = url.hostname.toLowerCase().replace(/^www\./, '');
    if (!['http:', 'https:'].includes(url.protocol) || hostProduto !== hostOrigem) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function limparUrlImagemVtex(valor, origem) {
  const imagem = imagemEnriquecidaValida(valor, origem);
  if (!imagem) return '';
  try {
    const url = new URL(imagem);
    ['w', 'width', 'h', 'height', 'quality', 'q', 'fit', 'format'].forEach((chave) => url.searchParams.delete(chave));
    return url.toString();
  } catch {
    return imagem;
  }
}

function linkCanonicoVtex(produto, origem) {
  const link = urlProdutoDaLoja(produto.link, origem);
  if (link) return link;
  const slug = String(produto.linkText || '').trim().replace(/^\/+|\/+$/g, '');
  return slug ? urlProdutoDaLoja('/' + slug + '/p', origem) : '';
}

function extrairContextoAwin(produto) {
  if (produto._dadosEnriquecimentoAwin) {
    const contextoFeed = contextoLojaDoFeed(produto._dadosEnriquecimentoAwin);
    if (contextoFeed) return contextoFeed;
  }
  try {
    const afiliado = new URL(produto.link_afiliado);
    const destino = afiliado.searchParams.get('ued');
    if (!destino) return null;
    const loja = new URL(destino);
    if (!['http:', 'https:'].includes(loja.protocol)) return null;
    return {
      origem: loja.origin,
      merchantId: afiliado.searchParams.get('awinmid') || '',
      destinoAtual: destino
    };
  } catch {
    return null;
  }
}

function montarLinkAwinDireto(merchantId, productUrl) {
  const tracking = new URL('https://www.awin1.com/cread.php');
  tracking.searchParams.set('awinmid', merchantId);
  tracking.searchParams.set('awinaffid', '750521');
  tracking.searchParams.set('clickref', SITE_SUB_ID);
  tracking.searchParams.set('ued', productUrl);
  return tracking.toString();
}

async function fetchLojaComTimeout(url, json = false, referer = '') {
  const headers = {
    'User-Agent': USER_AGENT_ENRIQUECIMENTO,
    Accept: json ? 'application/json' : 'text/html,application/xhtml+xml'
  };
  if (referer) headers.Referer = referer;
  return fetch(url, {
    method: 'GET',
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_ENRIQUECIMENTO_MS),
    headers
  });
}

function textoProdutoVtex(produto) {
  const partes = [
    produto.productName, produto.productTitle, produto.brand,
    produto.productReference, produto.linkText, produto.description
  ];
  for (const item of produto.items || []) {
    partes.push(item.name, item.itemName, item.nameComplete);
    for (const variacao of item.variations || []) partes.push(variacao.name, variacao.values?.join(' '));
  }
  return partes.filter(Boolean).join(' ');
}

function escolherProdutoVtex(resultados, titulo, origem) {
  const lista = Array.isArray(resultados) ? resultados : (Array.isArray(resultados?.products) ? resultados.products : []);
  if (!lista.length) return null;
  let melhor = null;
  let melhorPontos = -Infinity;
  for (const item of lista) {
    const imagem = limparUrlImagemVtex(item.items?.[0]?.images?.[0]?.imageUrl, origem);
    if (!imagem) continue;
    const pontos = pontuarCorrespondenciaProduto(titulo, textoProdutoVtex(item));
    if (pontos > melhorPontos) {
      const link = linkCanonicoVtex(item, origem);
      melhor = { imagem, link, pontos };
      melhorPontos = pontos;
    }
  }
  return melhor && melhor.pontos >= 2 ? melhor : null;
}

function percorrerProdutosJsonLd(dado, encontrados = []) {
  if (!dado || typeof dado !== 'object') return encontrados;
  if (Array.isArray(dado)) {
    for (const item of dado) percorrerProdutosJsonLd(item, encontrados);
    return encontrados;
  }
  const tipo = Array.isArray(dado['@type']) ? dado['@type'] : [dado['@type']];
  if (tipo.some((valor) => String(valor || '').toLowerCase() === 'product')) encontrados.push(dado);
  if (dado['@graph']) percorrerProdutosJsonLd(dado['@graph'], encontrados);
  return encontrados;
}

function atributoHtml(tag, nome) {
  const regex = new RegExp("(?:^|\\s)" + nome + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i");
  const match = tag.match(regex);
  return match ? (match[1] || match[2] || match[3] || '') : '';
}

function extrairProdutoGenerico(html, titulo, origem) {
  const produtosJsonLd = [];
  const scripts = html.match(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) || [];
  for (const script of scripts) {
    const conteudo = script.replace(/^<script\b[^>]*>/i, '').replace(/<\/script>$/i, '').trim();
    try {
      percorrerProdutosJsonLd(JSON.parse(decodeHtmlEntities(conteudo)), produtosJsonLd);
    } catch {}
  }

  let melhor = null;
  let melhorPontos = -Infinity;
  for (const produto of produtosJsonLd) {
    const imagemValor = Array.isArray(produto.image) ? produto.image[0] : produto.image;
    const imagem = imagemEnriquecidaValida(
      typeof imagemValor === 'string' ? imagemValor : imagemValor?.url,
      origem
    );
    if (!imagem || /logo|brandmark|banner|icon|sprite|payment|selo/i.test(imagem)) continue;
    const link = urlProdutoDaLoja(produto.url || produto['@id'], origem);
    const pontos = pontuarCorrespondenciaProduto(titulo, [produto.name, produto.brand?.name || produto.brand, produto.description].filter(Boolean).join(' '));
    if (imagem && pontos > melhorPontos) {
      melhor = { imagem, link, pontos };
      melhorPontos = pontos;
    }
  }
  if (melhor && melhor.pontos >= 2) return melhor;

  const imagens = [...html.matchAll(/<img\b[^>]*>/gi)];
  for (const ocorrencia of imagens) {
    const tag = ocorrencia[0];
    const indice = ocorrencia.index;
    const imagem = [
      atributoHtml(tag, 'src'),
      atributoHtml(tag, 'data-src'),
      atributoHtml(tag, 'data-original'),
      atributoHtml(tag, 'data-lazy-src')
    ].map((fonte) => imagemEnriquecidaValida(fonte, origem)).find(Boolean);
    if (!imagem) continue;
    const fonte = imagem;
    const textoTag = [atributoHtml(tag, 'alt'), atributoHtml(tag, 'title'), atributoHtml(tag, 'class')].join(' ');
    if (/logo|icon|sprite|banner|payment|selo|flag|placeholder/i.test(textoTag + ' ' + fonte)) continue;
    const inicioAncora = html.lastIndexOf('<a', indice);
    const fimAncora = html.lastIndexOf('</a>', indice);
    let link = '';
    if (inicioAncora > fimAncora) {
      const fimTagAncora = html.indexOf('>', inicioAncora);
      if (fimTagAncora > inicioAncora && fimTagAncora < indice) {
        link = atributoHtml(html.slice(inicioAncora, fimTagAncora + 1), 'href');
      }
    }
    const productUrl = urlProdutoDaLoja(link, origem);
    const inicio = Math.max(0, indice - 600);
    const contexto = html.slice(inicio, Math.min(html.length, indice + tag.length + 300));
    const textoContexto = decodeHtmlEntities(contexto.replace(/<[^>]+>/g, ' '));
    const pontos = pontuarCorrespondenciaProduto(titulo, textoTag + ' ' + textoContexto);
    if (pontos > melhorPontos) {
      melhor = { imagem, link: productUrl, pontos };
      melhorPontos = pontos;
    }
  }
  return melhor && melhor.pontos >= 1 ? melhor : null;
}

function extrairImagemSocialProduto(html, origem) {
  const tags = String(html || "").match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const property = atributoHtml(tag, "property") || atributoHtml(tag, "name");
    if (!/^(?:og:image|twitter:image)$/i.test(property)) continue;
    const raw = decodeHtmlEntities(atributoHtml(tag, "content"));
    const image = imagemEnriquecidaValida(raw, origem);
    if (image && !/\.ico(?:$|[?#])|favicon|google\.com\/s2\/favicons|no[-_]?image|placeholder|logo|brandmark|banner|icon|sprite|payment|selo/i.test(image)) return image;
  }
  return "";
}

async function extrairFotoDaUrlOriginal(produto, contexto) {
  const destino = String(contexto?.destinoAtual || "").trim();
  if (!destino) return null;
  try {
    const url = new URL(destino);
    const origin = new URL(contexto.origem);
    const mesmoAnunciante = url.hostname === origin.hostname
      || url.hostname.endsWith("." + origin.hostname)
      || origin.hostname.endsWith("." + url.hostname);
    if (!["http:", "https:"].includes(url.protocol) || !mesmoAnunciante || url.pathname === "/") return null;
    const response = await fetchLojaComTimeout(url.toString(), false, contexto.origem + "/");
    if (!response.ok) return null;
    const html = (await response.text()).slice(0, 1500000);
    const product = extrairProdutoGenerico(html, produto.titulo, contexto.origem);
    if (product?.imagem) return { ...product, link: product.link || url.toString(), origem: "jsonld_product_image" };
    const socialImage = extrairImagemSocialProduto(html, contexto.origem);
    if (socialImage) return { imagem: socialImage, link: url.toString(), origem: "og:image" };
  } catch (error) {
    if (error.name !== "AbortError" && error.name !== "TimeoutError") {
      console.warn("Falha ao extrair foto da URL original (" + (produto.anunciante || "Awin") + "): " + error.message);
    }
  }
  return null;
}

async function consultarImagemProdutoLoja(produto, contexto) {
  // Primeiro tenta a URL de produto recebida no parâmetro ued do feed, sem recorrer a logos.
  const fotoOriginal = await extrairFotoDaUrlOriginal(produto, contexto);
  if (fotoOriginal?.imagem) return fotoOriginal;
  const termoLimpo = limparTituloBusca(produto.titulo);
  if (!termoLimpo) return null;
  const termo = encodeURIComponent(termoLimpo);
  const host = new URL(contexto.origem).hostname.toLowerCase().replace(/^www\./, '');
  const stanley = contexto.merchantId === '30599' || host === 'stanley1913.com.br';
  const dominioVtex = stanley || host.endsWith('.myvtex.com')
    || host.includes('vtexcommercestable.com.br') || host.includes('vtex');

  if (dominioVtex) {
    const referer = contexto.origem.replace(/\/$/, '') + '/';
    if (stanley) {
      const endpointIntelligent = contexto.origem
        + '/api/io/_v/api/intelligent-search/product_search/?query=' + termo + '&count=3';
      try {
        const resposta = await fetchLojaComTimeout(endpointIntelligent, true, referer);
        if (resposta.ok) {
          const encontrado = escolherProdutoVtex(await resposta.json(), produto.titulo, contexto.origem);
          if (encontrado?.imagem && encontrado?.link) return encontrado;
        } else {
          console.warn('Stanley Intelligent Search HTTP ' + resposta.status + ' para "' + termoLimpo + '".');
        }
      } catch (erro) {
        console.warn('Falha na Stanley Intelligent Search: ' + erro.message);
      }
    }
    const endpointVtex = contexto.origem
      + '/api/catalog_system/pub/products/search?ft=' + termo + '&_from=0&_to=2';
    try {
      const resposta = await fetchLojaComTimeout(endpointVtex, true, referer);
      if (!resposta.ok) {
        console.warn('Busca VTEX indisponível em ' + host + ': HTTP ' + resposta.status);
        return null;
      }
      return escolherProdutoVtex(await resposta.json(), produto.titulo, contexto.origem);
    } catch (erro) {
      if (erro.name !== 'AbortError' && erro.name !== 'TimeoutError') console.warn('Falha na consulta VTEX (' + host + '): ' + erro.message);
      return null;
    }
  }
  try {
    const resposta = await fetchLojaComTimeout(contexto.origem + '/busca?q=' + termo, false);
    if (!resposta.ok) return null;
    return extrairProdutoGenerico(await resposta.text(), produto.titulo, contexto.origem);
  } catch (erro) {
    if (erro.name !== 'AbortError' && erro.name !== 'TimeoutError') console.warn('Falha na busca da loja (' + host + '): ' + erro.message);
    return null;
  }
}

async function enriquecerProdutosSemImagem(produtos) {
  const candidatos = produtos.filter((produto) => {
    const contexto = extrairContextoAwin(produto);
    const eStanley = contexto?.merchantId === '30599' || /stanley\s*br/i.test(String(produto.anunciante || ''));
    const imagemLocalValida = imagemEnriquecidaValida(produto.imagem_url, contexto?.origem || 'https://www.stanley1913.com.br/');
    return eStanley || !imagemLocalValida;
  }).slice(0, LIMITE_ENRIQUECIMENTO_IMAGENS);

  let enriquecidosComFotoELink = 0;
  let consultasRealizadas = 0;
  let exemploStanley = null;
  console.log('Fila de enriquecimento: ' + candidatos.length + ' produtos sem imagem válida ou Stanley BR para atualização de foto/link (limite ' + LIMITE_ENRIQUECIMENTO_IMAGENS + ').');

  for (let indice = 0; indice < candidatos.length; indice += 1) {
    if (indice > 0) await new Promise((resolver) => setTimeout(resolver, PAUSA_ENRIQUECIMENTO_MS));
    const produto = candidatos[indice];
    const contexto = extrairContextoAwin(produto);
    if (!contexto) continue;
    consultasRealizadas += 1;
    const encontrado = await consultarImagemProdutoLoja(produto, contexto);
    if (!encontrado?.imagem || !encontrado?.link) continue;
    produto.imagem_url = encontrado.imagem;
    produto.link_afiliado = montarLinkAwinDireto(contexto.merchantId || '30599', encontrado.link);
    enriquecidosComFotoELink += 1;
    if (!exemploStanley && (contexto.merchantId === '30599' || /stanley\s*br/i.test(String(produto.anunciante || '')))) {
      exemploStanley = { titulo: produto.titulo, imagem_url: produto.imagem_url, link_afiliado: produto.link_afiliado };
    }
  }
  console.log('Enriquecimento concluído: ' + enriquecidosComFotoELink + ' produtos receberam foto oficial e link Awin direto; consultas realizadas: ' + consultasRealizadas + '.');
  console.log(exemploStanley
    ? 'Exemplo real Stanley BR: ' + JSON.stringify(exemploStanley)
    : 'Exemplo Stanley BR: nenhum produto retornou correspondência com foto e link canônico nesta execução.');
  return enriquecidosComFotoELink;
}

function imagemValida(valor) {
  return urlValida(valor);
}

async function processarFeedEmStreaming(feedUrl, token, aoLerRegistro) {
  const resposta = await fetch(feedUrl, {
    method: 'GET',
    redirect: 'follow',
    headers: {
      Accept: 'text/csv, text/tab-separated-values, application/gzip, */*',
      Authorization: 'Bearer ' + token
    }
  });
  if (!resposta.ok) throw new Error('Falha ao baixar feed Awin: HTTP ' + resposta.status);
  if (!resposta.body) throw new Error('A resposta do feed Awin não disponibilizou fluxo de leitura.');

  const leitor = resposta.body.getReader();
  const primeiro = await leitor.read();
  if (primeiro.done || !primeiro.value) throw new Error('Feed Awin vazio.');
  const amostras = [Buffer.from(primeiro.value)];
  let tamanhoAmostra = amostras[0].length;
  while (!amostras.some((parte) => parte.includes(0x0a)) && tamanhoAmostra < 65536) {
    const proximo = await leitor.read();
    if (proximo.done) break;
    const parte = Buffer.from(proximo.value);
    amostras.push(parte);
    tamanhoAmostra += parte.length;
  }
  const prefixo = Buffer.concat(amostras);
  const compactado = prefixo.length >= 2 && prefixo[0] === 0x1f && prefixo[1] === 0x8b;
  async function* origem() {
    yield prefixo;
    while (true) {
      const { value, done } = await leitor.read();
      if (done) break;
      yield Buffer.from(value);
    }
  }
  let fluxo = Readable.from(origem());
  if (compactado) fluxo = fluxo.pipe(zlib.createGunzip());

  const iterador = fluxo[Symbol.asyncIterator]();
  const primeiroBloco = await iterador.next();
  if (primeiroBloco.done) throw new Error('Feed Awin vazio após descompactação.');
  const delimitador = detectarDelimitador(Buffer.from(primeiroBloco.value).toString('utf8').replace(/^\uFEFF/, ''));
  async function* blocosDescompactados() {
    yield primeiroBloco.value;
    while (true) {
      const proximo = await iterador.next();
      if (proximo.done) break;
      yield proximo.value;
    }
  }
  const decoder = new TextDecoder('utf-8');
  let cabecalhos = null;
  let linha = [];
  let campo = '';
  let emAspas = false;
  let primeiroCaractere = true;
  let registrosLidos = 0;

  const concluirLinha = () => {
    linha.push(campo.replace(/\r$/, ''));
    const valores = linha;
    linha = [];
    campo = '';
    if (!valores.some((valor) => valor.trim() !== '')) return;
    if (!cabecalhos) {
      cabecalhos = valores.map((valor, indice) => {
        const limpo = valor.replace(/^\uFEFF/, '').trim();
        return limpo || ('coluna_' + (indice + 1));
      });
      return;
    }
    const registro = {};
    for (let i = 0; i < cabecalhos.length; i += 1) {
      const nome = semAcentos(cabecalhos[i].trim());
      let valor = valores[i] ?? '';
      if (nome === 'description' || nome === 'product_short_description') valor = limparDescricao(valor);
      else if (nome === 'product_name' || nome === 'merchant_name' || nome === 'brand_name' || nome === 'brand') valor = decodeHtmlEntities(valor).slice(0, 300);
      else if (nome === 'category_name' || nome === 'merchant_category') valor = valor.slice(0, 180);
      registro[cabecalhos[i]] = valor;
    }
    registrosLidos += 1;
    aoLerRegistro(registro);
  };

  for await (const bytes of blocosDescompactados()) {
    const texto = decoder.decode(bytes, { stream: true });
    for (let i = 0; i < texto.length; i += 1) {
      let caractere = texto[i];
      if (primeiroCaractere) {
        primeiroCaractere = false;
        if (caractere === '\uFEFF') continue;
      }
      const nomeCampo = cabecalhos ? semAcentos(cabecalhos[linha.length] || '') : '';
      const limiteCampo = !cabecalhos ? 512
        : (nomeCampo === 'description' || nomeCampo === 'product_short_description') ? 3000
          : (nomeCampo === 'aw_deep_link' || nomeCampo === 'aw_image_url' || nomeCampo === 'merchant_image_url') ? 2048
            : (nomeCampo === 'product_name' || nomeCampo === 'merchant_name' || nomeCampo === 'brand_name' || nomeCampo === 'brand') ? 300
              : 512;
      if (emAspas) {
        if (caractere === '"') {
          if (texto[i + 1] === '"') {
            if (campo.length < limiteCampo) campo += '"';
            i += 1;
          } else emAspas = false;
        } else if (campo.length < limiteCampo) campo += caractere;
      } else if (caractere === '"' && campo.length === 0) emAspas = true;
      else if (caractere === delimitador) {
        linha.push(campo);
        campo = '';
      } else if (caractere === '\n') concluirLinha();
      else if (campo.length < limiteCampo) campo += caractere;
    }
  }
  const restante = decoder.decode();
  if (restante && campo.length < 512) campo += restante;
  if (campo.length || linha.length) concluirLinha();
  if (!cabecalhos) throw new Error('O feed recebido não contém cabeçalho nem registros.');
  return registrosLidos;
}

function escaparXml(valor) {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function gerarSitemap(produtos, atualizadoEm) {
  const { gerarUrlProduto } = await import('../shared/product-url.mjs');
  const data = String(atualizadoEm || new Date().toISOString()).slice(0, 10);
  const urls = [];
  const idsProdutos = new Set();
  let totalProdutos = 0;

  const produtosOrdenados = [...produtos].sort((a, b) =>
    Number(/^(?:oferta-[a-f0-9]{10}|awin_of_[a-f0-9]{10})$/i.test(b?.id || '')) - Number(/^(?:oferta-[a-f0-9]{10}|awin_of_[a-f0-9]{10})$/i.test(a?.id || ''))
    || Number(b?.desconto_percentual || 0) - Number(a?.desconto_percentual || 0)
  );
  for (const produto of produtosOrdenados) {
    if (totalProdutos >= 2000) break;
    const id = String(produto?.id ?? '').trim();
    if (!id || idsProdutos.has(id) || /[\\/?#\\s]/.test(id)) continue;
    const loc = gerarUrlProduto(produto);
    if (!/^https:\/\/ofertasincriveis\.deab\.com\.br\/p\/[a-z0-9_-]+$/i.test(loc)) continue;
    idsProdutos.add(id);
    urls.push({
      loc,
      lastmod: data,
      changefreq: 'weekly',
      priority: '0.5'
    });
    totalProdutos += 1;
  }

  let cupons = [];
  try {
    const conteudoCupons = await fs.readFile(path.join(DATA_DIR, 'cupons.json'), 'utf8');
    const dadosCupons = JSON.parse(conteudoCupons);
    if (Array.isArray(dadosCupons)) cupons = dadosCupons;
  } catch (error) {
    console.warn('Não foi possível carregar cupons para o sitemap:', error?.message || error);
  }

  const idsCupons = new Set();
  let totalCupons = 0;
  for (const cupom of cupons) {
    const idOriginal = String(cupom?.id ?? '').trim();
    const codigo = idOriginal.replace(/^cupom-/i, '');
    if (!codigo || !/^[a-z0-9_-]+$/i.test(codigo)) continue;
    if (!String(cupom?.cupom ?? '').trim() || !String(cupom?.link_afiliado ?? '').trim()) continue;
    const chave = codigo.toLowerCase();
    if (idsCupons.has(chave)) continue;
    idsCupons.add(chave);
    urls.push({
      loc: 'https://ofertasincriveis.deab.com.br/p/cupom-' + encodeURIComponent(codigo),
      lastmod: data,
      changefreq: 'weekly',
      priority: '0.5'
    });
    totalCupons += 1;
  }

  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + urls.map((item) => '  <url>\n'
      + '    <loc>' + escaparXml(item.loc) + '</loc>\n'
      + '    <lastmod>' + item.lastmod + '</lastmod>\n'
      + '    <changefreq>' + item.changefreq + '</changefreq>\n'
      + '    <priority>' + item.priority + '</priority>\n'
      + '  </url>').join('\n')
    + '\n</urlset>\n';
  const temporario = path.join(ROOT, 'sitemap.xml.tmp');
  await fs.writeFile(temporario, xml, 'utf8');
  await fs.rename(temporario, path.join(ROOT, 'sitemap.xml'));
  console.log('Sitemap atualizado: ' + urls.length + ' URLs (' + totalProdutos + ' produtos, ' + totalCupons + ' cupons).');
}
async function gravarJson(arquivo, conteudo, compacto = false) {
  await fs.mkdir(path.dirname(arquivo), { recursive: true });
  const temporario = arquivo + '.tmp';
  await fs.writeFile(temporario, JSON.stringify(conteudo, null, compacto ? 0 : 2) + '\n', 'utf8');
  await fs.rename(temporario, arquivo);
}

// Desempata produtos com o mesmo desconto por qualidade dos dados e completude.
function pontuacaoRelevancia(produto) {
  let pontos = 0;
  if (imagemValida(produto.imagem_url)) pontos += 4;
  if (urlValida(produto.link_afiliado)) pontos += 3;
  if (String(produto.marca || '').trim()) pontos += 1;
  if (String(produto.descricao || '').trim().length >= 80) pontos += 1;
  if (Number(produto.preco_original) > Number(produto.preco_atual)) pontos += 1;
  return pontos;
}

function compararProdutosPorLoja(a, b) {
  const fotoA = Boolean(a.imagem_url);
  const fotoB = Boolean(b.imagem_url);
  if (fotoA !== fotoB) return fotoB - fotoA;
  const descontoA = Number(a.desconto_percentual) || 0;
  const descontoB = Number(b.desconto_percentual) || 0;
  if (descontoA !== descontoB) return descontoB - descontoA;
  return pontuacaoRelevancia(b) - pontuacaoRelevancia(a);
}

// Min-heap limitado: a raiz é sempre o pior candidato retido.
// Mantém no máximo 2.500 produtos por loja em O(log n) por linha.
function inserirCandidatoLimitado(heap, produto, limite) {
  const compararHeap = (a, b) => compararProdutosPorLoja(a, b)
    || String(a.id).localeCompare(String(b.id));
  const compararPior = (a, b) => compararHeap(a, b) > 0;
  if (heap.length < limite) {
    heap.push(produto);
    let indice = heap.length - 1;
    while (indice > 0) {
      const pai = Math.floor((indice - 1) / 2);
      if (compararHeap(heap[pai], heap[indice]) >= 0) break;
      [heap[pai], heap[indice]] = [heap[indice], heap[pai]];
      indice = pai;
    }
    return;
  }
  if (compararHeap(produto, heap[0]) >= 0) return;
  heap[0] = produto;
  let indice = 0;
  while (true) {
    const esquerda = indice * 2 + 1;
    const direita = esquerda + 1;
    let pior = indice;
    if (esquerda < heap.length && compararPior(heap[esquerda], heap[pior])) pior = esquerda;
    if (direita < heap.length && compararPior(heap[direita], heap[pior])) pior = direita;
    if (pior === indice) break;
    [heap[indice], heap[pior]] = [heap[pior], heap[indice]];
    indice = pior;
  }
}


function chaveTituloSemVariacaoEletrica(titulo) {
  return semAcentos(titulo)
    .replace(/\b(?:110|127|220)\s*v\b/gi, ' ')
    .replace(/\bbivolt\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function deduplicarPorLojaETitulo(produtos) {
  const unicos = new Map();
  for (const produto of produtos) {
    const loja = semAcentos(produto.anunciante || 'sem anunciante').trim();
    const titulo = chaveTituloSemVariacaoEletrica(produto.titulo);
    const chave = loja + '|' + titulo;
    const existente = unicos.get(chave);
    if (!existente || compararProdutosPorLoja(produto, existente) < 0) {
      unicos.set(chave, produto);
    }
  }
  return [...unicos.values()];
}

// Distribui o teto global proporcionalmente ao estoque elegível de cada loja,
// respeitando 1.800 itens por anunciante e sem desperdiçar vagas disponíveis.
function distribuirVagasProporcionais(grupos, tetoGlobal, limiteLoja) {
  const alocacoes = new Map([...grupos].map(([loja, itens]) => [loja, 0]));
  let vagas = Math.min(tetoGlobal, [...grupos.values()].reduce((soma, itens) => soma + Math.min(itens.length, limiteLoja), 0));
  while (vagas > 0) {
    const ativos = [...grupos.entries()].filter(([loja, itens]) =>
      alocacoes.get(loja) < Math.min(itens.length, limiteLoja)
    );
    if (!ativos.length) break;
    const estoqueTotal = ativos.reduce((soma, [loja, itens]) =>
      soma + (itens.length - alocacoes.get(loja)), 0
    );
    const rodada = [];
    let distribuidas = 0;
    for (const [loja, itens] of ativos) {
      const restante = itens.length - alocacoes.get(loja);
      const quota = Math.min(restante, limiteLoja - alocacoes.get(loja),
        Math.floor(vagas * restante / estoqueTotal));
      if (quota > 0) rodada.push([loja, quota]);
    }
    for (const [loja, quota] of rodada) {
      alocacoes.set(loja, alocacoes.get(loja) + quota);
      distribuidas += quota;
    }
    vagas -= distribuidas;
    if (vagas <= 0) break;
    // Distribui sobras fracionárias uma a uma, com maior estoque remanescente primeiro.
    const sobras = ativos
      .map(([loja, itens]) => ({loja, restante: Math.min(itens.length, limiteLoja) - alocacoes.get(loja)}))
      .filter(item => item.restante > 0)
      .sort((a,b) => b.restante-a.restante);
    if (!distribuidas && sobras.length) {
      for (const item of sobras) {
        if (!vagas) break;
        alocacoes.set(item.loja, alocacoes.get(item.loja)+1);
        vagas -= 1;
      }
    } else if (distribuidas && vagas > 0) {
      for (const item of sobras) {
        if (!vagas) break;
        alocacoes.set(item.loja, alocacoes.get(item.loja)+1);
        vagas -= 1;
      }
    }
  }
  return alocacoes;
}

function intercalarPorAnunciante(produtos, porRodada = 2) {
  const grupos = new Map();
  for (const produto of produtos) {
    const chave = semAcentos(produto.anunciante || 'sem anunciante').trim();
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(produto);
  }

  const lojas = [...grupos.entries()].map(([chave, itens]) => ({
    chave,
    itens: [...itens].sort(compararProdutosPorLoja),
    posicao: 0
  })).sort((a, b) =>
    prioridadeMarca(a.itens[0]?.anunciante) - prioridadeMarca(b.itens[0]?.anunciante)
    || compararProdutosPorLoja(a.itens[0] || {}, b.itens[0] || {})
  );

  const ordenados = [];
  let restantes = lojas.length;
  while (restantes > 0) {
    restantes = 0;
    for (const loja of lojas) {
      let adicionados = 0;
      while (adicionados < porRodada && loja.posicao < loja.itens.length) {
        ordenados.push(loja.itens[loja.posicao]);
        loja.posicao += 1;
        adicionados += 1;
      }
      if (loja.posicao < loja.itens.length) restantes += 1;
    }
  }
  return ordenados;
}

async function gerarArquivos(produtos, atualizadoEm) {
  produtos = produtos.map(produto => ({ ...produto, marca: normalizarMarcaProduto(produto) || null }));
  // Garante que toda a primeira faixa do catálogo seja composta por fotos reais.
  // A diversidade por anunciante é aplicada separadamente dentro de cada grupo.
  const comFoto = produtos.filter((produto) => Boolean(produto.imagem_url));
  const semFoto = produtos.filter((produto) => !produto.imagem_url);
  produtos = [
    ...intercalarPorAnunciante(comFoto, 2),
    ...intercalarPorAnunciante(semFoto, 2)
  ];
  const blocos = [];
  for (let inicio = 0; inicio < produtos.length; inicio += BLOCK_SIZE) {
    blocos.push(produtos.slice(inicio, inicio + BLOCK_SIZE));
  }

  // Mantém somente produtos aptos para exibição nos destaques.
  // O filtro anti-adulto já foi aplicado durante a normalização.
  const candidatosDestaque = produtos.filter((produto) =>
    Boolean(produto.titulo)
    && Number(produto.preco_atual) > 0
    && Boolean(produto.link_afiliado)
    && urlValida(produto.link_afiliado)
    && Boolean(produto.imagem_url)
    && imagemValida(produto.imagem_url)
  );

  const ordenarComDiversidade = (lista, anuncianteAnterior = '') => {
    const restantes = [...lista].sort((a, b) =>
      prioridadeMarca(a.anunciante) - prioridadeMarca(b.anunciante)
      || (b.desconto_percentual ?? -1) - (a.desconto_percentual ?? -1)
    );
    const ordenados = [];
    let anterior = anuncianteAnterior;

    while (restantes.length) {
      // Prefere o maior desconto de um anunciante diferente do item anterior.
      // Se não houver alternativa, usa o melhor restante para não perder vagas.
      let indice = restantes.findIndex((produto) =>
        String(produto.anunciante || '').trim().toLowerCase()
        !== String(anterior || '').trim().toLowerCase()
      );
      if (indice < 0) indice = 0;

      const [produto] = restantes.splice(indice, 1);
      ordenados.push(produto);
      anterior = produto.anunciante;
    }

    return ordenados;
  };

  const comDesconto = ordenarComDiversidade(
    candidatosDestaque.filter((produto) => Number(produto.desconto_percentual) > 0)
  );
  const idsPrioritarios = new Set(comDesconto.map((produto) => produto.id));
  const complementares = ordenarComDiversidade(
    candidatosDestaque.filter((produto) => !idsPrioritarios.has(produto.id)),
    comDesconto.length ? comDesconto[comDesconto.length - 1].anunciante : ''
  );

  // Primeiro entram os maiores descontos positivos; depois, os melhores
  // produtos com imagem e preço válidos até completar o limite de 60.
  const destaques = [...comDesconto, ...complementares].slice(0, 60);

  const camposIndice = ['id', 'titulo', 'anunciante', 'categoria', 'marca', 'preco_atual', 'preco_original', 'desconto_percentual', 'rede', 'bloco'];
  // Dicionários evitam repetir os nomes de lojas, categorias, redes e blocos milhares de vezes.
  const dicionarios = {
    anunciantes: [...new Set(produtos.map((produto) => sanitizarNomeLoja(produto.anunciante)).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })),
    categorias: [...new Set(produtos.map((produto) => produto.categoria))],
    marcas: [...new Set(produtos.map((produto) => String(produto.marca || '').trim()).filter(Boolean))],
    redes: [...new Set(produtos.map((produto) => produto.rede))],
    blocos: [...new Set(produtos.map((_, posicao) => 'bloco-' + String(Math.floor(posicao / BLOCK_SIZE) + 1).padStart(2, '0') + '.json'))]
  };
  const indices = Object.fromEntries(Object.entries(dicionarios).map(([chave, valores]) => [
    chave, new Map(valores.map((valor, indice) => [valor, indice]))
  ]));
  const montarIndice = (limiteTitulo) => {
    const itens = [];
    let bytesItens = 0;
    for (let posicao = 0; posicao < produtos.length; posicao += 1) {
      const produto = produtos[posicao];
      const entrada = [
        produto.id, String(produto.titulo || '').slice(0, limiteTitulo),
        indices.anunciantes.get(produto.anunciante),
        indices.categorias.get(produto.categoria),
        indices.marcas.get(String(produto.marca || '').trim()) ?? -1,
        produto.preco_atual, produto.preco_original, produto.desconto_percentual,
        indices.redes.get(produto.rede),
        indices.blocos.get('bloco-' + String(Math.floor(posicao / BLOCK_SIZE) + 1).padStart(2, '0') + '.json')
      ];
      bytesItens += Buffer.byteLength(JSON.stringify(entrada), 'utf8');
      if (itens.length) bytesItens += 1;
      itens.push(entrada);
    }
    const documento = { campos: camposIndice, dicionarios, itens };
    const bytesEstrutura = Buffer.byteLength(JSON.stringify({ campos: camposIndice, dicionarios, itens: [] }), 'utf8') - 2;
    return { documento, bytes: bytesEstrutura + bytesItens };
  };
  let limiteTitulo = 120;
  let resultadoIndice = montarIndice(limiteTitulo);
  let indiceDocumento = resultadoIndice.documento;
  let indiceBytes = resultadoIndice.bytes;
  while (indiceBytes >= 2800000 && limiteTitulo > 40) {
    limiteTitulo -= 10;
    resultadoIndice = montarIndice(limiteTitulo);
    indiceDocumento = resultadoIndice.documento;
    indiceBytes = resultadoIndice.bytes;
  }
  if (indiceBytes >= 3000000) {
    throw new Error('Índice de busca excedeu 3 MB (' + indiceBytes + ' bytes); os arquivos existentes foram preservados.');
  }
  console.log('Índice de busca: ' + indiceBytes + ' bytes; títulos indexados até ' + limiteTitulo + ' caracteres.');

  await fs.mkdir(BLOCKS_DIR, { recursive: true });
  const arquivosAntigos = await fs.readdir(BLOCKS_DIR);
  await Promise.all(arquivosAntigos
    .filter((nome) => /^bloco-\d+\.json$/i.test(nome))
    .map((nome) => fs.rm(path.join(BLOCKS_DIR, nome), { force: true })));

  await gravarJson(path.join(DATA_DIR, 'destaques.json'), destaques);
  await gravarJson(path.join(DATA_DIR, 'indice-busca.json'), indiceDocumento, true);

  for (let indiceBloco = 0; indiceBloco < blocos.length; indiceBloco += 1) {
    const numeroBloco = String(indiceBloco + 1).padStart(2, '0');
    await gravarJson(
      path.join(BLOCKS_DIR, 'bloco-' + numeroBloco + '.json'),
      blocos[indiceBloco]
    );
  }

  await gravarJson(path.join(DATA_DIR, 'manifesto-catalogo.json'), {
    total_itens: produtos.length,
    total_blocos: blocos.length,
    redes_ativas: [...new Set(produtos.map((produto) => produto.rede))].sort(),
    atualizado_em: atualizadoEm
  });
  await gerarSitemap(produtos, atualizadoEm);
}

async function main() {
  // Diretório e promoções são auxiliares: falhas não podem bloquear o feed principal.
  try {
    const syncDirectory = require('node:child_process').spawnSync(
      process.execPath,
      [path.join(__dirname, 'sync-awin-programmes.js')],
      { stdio: 'inherit', env: process.env, timeout: 65000 }
    );
    if (syncDirectory.error) {
      console.warn('[Awin] Diretório/promoções auxiliares indisponíveis:', syncDirectory.error.message);
    } else if (syncDirectory.status !== 0) {
      console.warn('[Awin] Diretório/promoções auxiliares encerraram com status ' + syncDirectory.status + '; seguindo com os feeds principais.');
    }
  } catch (error) {
    console.warn('[Awin] Falha inesperada na etapa auxiliar; seguindo com os feeds principais:', error.message);
  }
  const feeds = String(process.env.AWIN_FEED_URL || '')
    .split(/\r?\n/)
    .flatMap((linha) => linha.split(/,\s*(?=https?:\/\/)/i))
    .map((value) => value.trim())
    .filter(Boolean);
  const token = process.env.AWIN_TOKEN;
  if (!feeds.length) throw new Error('A variável AWIN_FEED_URL não foi configurada.');
  if (!token) throw new Error('A variável AWIN_TOKEN não foi configurada.');

  await carregarConfigMarcas();
  const configuracaoNicho = await carregarConfiguracaoNichoAwin();
  const atualizadoEm = new Date().toISOString();
  const falhas = [];
  const porAnunciante = new Map();
  const LIMITE_BUFFER_LOJA = 2500;
  let registrosLidos = 0;
  let picoRss = process.memoryUsage().rss;

  const registrarCandidato = (registro) => {
    const anunciante = String(valorDe(registro, 'merchant_name') || '').trim();
    if (statusMarca(anunciante) === 'bloqueado') return;
    const produto = normalizarProduto(registro, atualizadoEm);
    if (!produto) return;
    const chave = semAcentos(produto.anunciante || 'sem anunciante').trim();
    if (!porAnunciante.has(chave)) porAnunciante.set(chave, []);
    const buffer = porAnunciante.get(chave);
    inserirCandidatoLimitado(buffer, produto, LIMITE_BUFFER_LOJA);
    if ((registrosLidos & 1023) === 0) picoRss = Math.max(picoRss, process.memoryUsage().rss);
  };

  for (const feedUrl of feeds) {
    try {
      const url = new URL(feedUrl);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('A URL deve usar HTTP ou HTTPS.');
      console.log('Processando feed Awin em streaming: ' + url.hostname);
      const lidos = await processarFeedEmStreaming(url.toString(), token, (registro) => {
        registrosLidos += 1;
        registrarCandidato(registro);
      });
      console.log('Registros processados neste feed: ' + lidos + '.');
    } catch (erro) {
      falhas.push(erro.message);
      console.error('Falha ao processar feed:', erro.message);
    }
  }
  if (!registrosLidos) throw new Error('Nenhum feed pôde ser processado. ' + falhas.join(' | '));

  const candidatos = [];
  try {
    const ofertas = JSON.parse(await fs.readFile(path.join(DATA_DIR, 'awin-ofertas.json'), 'utf8'));
    if (Array.isArray(ofertas)) {
      for (const oferta of ofertas) {
        const produto = {
          id: String(oferta.id || ''), rede: 'awin',
          anunciante: String(oferta.anunciante || '').trim(), titulo: String(oferta.titulo || '').trim(),
          marca: String(oferta.marca || '').trim(), descricao: String(oferta.descricao || '').trim(),
          categoria: String(oferta.categoria || 'Ofertas e Promoções').trim(),
          imagem_url: String(oferta.imagem_url || '').trim(),
          preco_original: Number(oferta.preco_original) || 0, preco_atual: Number(oferta.preco_atual) || 0,
          desconto_percentual: Number(oferta.desconto_percentual) || 0,
          comissao_estimada: oferta.comissao_estimada || '', link_afiliado: String(oferta.link_afiliado || '').trim(),
          sub_id: 'site_ofertas', validade_de: String(oferta.validade_de || ''), validade_ate: String(oferta.validade_ate || ''), atualizado_em: String(oferta.atualizado_em || atualizadoEm)
        };
        if (!/^(?:oferta-[a-f0-9]{10}|awin_of_[a-f0-9]{10})$/i.test(produto.id) || !produto.anunciante || !produto.titulo
          || !urlValida(produto.link_afiliado) || !urlValida(produto.imagem_url) || isAdulto(produto)) continue;
        candidatos.push(produto);
      }
      console.log('Ofertas promocionais Awin carregadas: ' + ofertas.length + '.');
    }
  } catch (erro) {
    if (erro.code !== 'ENOENT') console.warn('Não foi possível carregar data/awin-ofertas.json:', erro.message);
  }
  for (const itens of porAnunciante.values()) candidatos.push(...itens);
  const porId = new Map();
  for (const produto of candidatos) {
    const existente = porId.get(produto.id);
    if (!existente || compararProdutosPorLoja(produto, existente) < 0) porId.set(produto.id, produto);
  }
  const semDuplicados = deduplicarPorLojaETitulo([...porId.values()]);
  const grupos = new Map();
  for (const produto of semDuplicados) {
    const chave = semAcentos(produto.anunciante || 'sem anunciante').trim();
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(produto);
  }
  for (const itens of grupos.values()) itens.sort(compararProdutosPorLoja);
  const alocacoes = distribuirVagasProporcionais(grupos, 32000, 1800);
  const produtos = [];
  for (const [anunciante, itens] of grupos) {
    const limite = alocacoes.get(anunciante) || 0;
    produtos.push(...itens.slice(0, limite));
    console.log('Produtos por loja — ' + (itens[0]?.anunciante || anunciante) + ': ' + Math.min(itens.length, limite) + ' (candidatos retidos: ' + itens.length + ').');
  }
  console.log('Lojas ativas: ' + grupos.size + '; total após alocação proporcional: ' + produtos.length + '/32000.');
  if (!produtos.length) throw new Error('Nenhum produto válido foi encontrado (' + registrosLidos + ' registros lidos). Os arquivos atuais em data/ foram preservados.');

  await enriquecerProdutosSemImagem(produtos);
  picoRss = Math.max(picoRss, process.memoryUsage().rss);
  await gerarArquivos(produtos, atualizadoEm);
  const indicePath = path.join(DATA_DIR, 'indice-busca.json');
  const indiceBytesFinal = (await fs.stat(indicePath)).size;
  picoRss = Math.max(picoRss, process.memoryUsage().rss);
  console.log('Pico de memória RSS: ' + (picoRss / 1024 / 1024).toFixed(1) + ' MB.');
  console.log('Tamanho final de data/indice-busca.json: ' + indiceBytesFinal + ' bytes (' + (indiceBytesFinal / 1024 / 1024).toFixed(2) + ' MB).');
  console.log('Feeds configurados: ' + feeds.length + '; falhas: ' + falhas.length + '.');
  console.log('Registros lidos: ' + registrosLidos + '. Candidatos retidos: ' + candidatos.length + '. Produtos publicados: ' + produtos.length + '.');
  console.log('Blocos gerados: ' + Math.ceil(produtos.length / BLOCK_SIZE) + '. Arquivos estáticos atualizados em data/.');
}
main().catch((erro) => {
  console.error('Erro no coletor Awin:', erro.message);
  process.exitCode = 1;
});
