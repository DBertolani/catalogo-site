// Taxonomia compartilhada pelo catálogo Awin, ofertas promocionais e API.
const semAcentos = (valor) => String(valor ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const TAXONOMIA = [
  // Peças e serviços de reposição vêm primeiro para não herdar a categoria do aparelho.
  ["Peças e Acessórios", /\b(garantia estendida|anel de vedacao|placa de potencia|placa eletronica|placa de controle|porca|deslizador|gaveta|prateleira|termostato|termopar|rede eletrica|kit de instalacao|trempe|moldura|dobradica|parafuso|gaxeta|clipe|rolamento|limitador termico|celula de carga|valvula|filtro metalico|refil (original )?(para )?purificador|refil filtro|refil de filtro|sensor de temperatura|resistencia|capacitor|conector|presilha|puxador|direcionador de ar|pe nivelador|alojamento do filtro|bandeja retentora|haste de acionamento|adaptador de torneira|aparador de agua|transformador|protecao traseira|instalacao de (forno|lava loucas|cervejeira)|peca de reposicao|pecas de reposicao)\b/],
  ["Celulares e Smartphones", /\b(smartphone|celular|iphone|galaxy|motorola|xiaomi|redmi|poco|pixel|carregador de parede|carregador veicular|capa para celular|capa de celular|pelicula para celular|pelicula de celular|pelicula)\b/],
  ["Informática e Periféricos", /\b(notebook|laptop|computador|desktop|pc|monitor|mousepad|mouse|teclado|pen drive|hd externo|hd|ssd|memoria ram|placa de video|processador|placa mae|fonte atx|gabinete|impressora|webcam|roteador|repetidor|switch|adaptador wireless|cabo usb|cabo vga|estabilizador|nobreak|base com cooler|suporte para notebook|chromebook|macbook|tablet)\b/],
  ["Games", /\b(console|playstation|ps[345]|xbox|nintendo|controle gamer|joystick|controle de videogame|controle sem fio|controle para xbox|controle para playstation|cadeira gamer|videogame|jogo)\b/],
  ["TV, Áudio e Vídeo", /\b(smart tv|televisao|televisor|televis|soundbar|home theater|caixa de som|fone de ouvido|headset|microfone|toca discos|toca-discos|projetor|headphone)\b/],
  ["Eletrodomésticos", /\b(geladeira|refrigerador|frigobar|cervejeira|lava loucas|maquina de lavar|lavadora|lava e seca|secadora|fogao|cooktop|forno|microondas|micro ondas|coifa|depurador|freezer|adega|ar condicionado|climatizador|ventilador|cafeteira|coffee maker|liquidificador|air fryer|fritadeira sem oleo|fritadeira eletrica|aspirador|batedeira|purificador|bebedouro|ferro de passar|bi split|tri split)\b/],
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

const GRUPOS = [
 ["Air Fryer",/\b(air fryer|fritadeira sem oleo|fritadeira eletrica)\b/],["Lava e Seca",/\b(lava e seca|lavadora lava e seca)\b/],["Ar-Condicionado",/\b(ar condicionado|split inverter|bi split|tri split)\b/],["Cafeteiras",/\b(cafeteira|coffee maker|maquina de espresso|maquina de cafe)\b/],["Aspiradores",/\b(robo aspirador|aspirador|aspiracao)\b/],["Geladeiras",/\b(geladeira|refrigerador|frigobar)\b/],["Lavadoras",/\b(lavadora|maquina de lavar|lava loucas|secadora)\b/],["Fornos",/\b(forno|microondas|micro ondas)\b/],["Climatização",/\b(climatizador|ventilador|umidificador)\b/],
 ["Notebooks",/\b(notebook|laptop|chromebook|macbook)\b/],["Monitores",/\b(monitor)\b/],["Periféricos",/\b(mouse|teclado|headset|mousepad|webcam)\b/],["Armazenamento",/\b(ssd|hd externo|pen drive|memoria ram)\b/],["Componentes",/\b(placa de video|processador|placa mae|fonte atx|gabinete)\b/],["Impressoras",/\b(impressora|multifuncional|toner|cartucho)\b/],["Rede e Conectividade",/\b(roteador|repetidor|switch|adaptador wireless)\b/],["Tablets",/\b(tablet)\b/],["Smartphones",/\b(smartphone|celular|iphone|galaxy|redmi|poco|pixel)\b/],["Acessórios para Celular",/\b(carregador de parede|carregador veicular|capa para celular|pelicula)\b/],["Televisores",/\b(smart tv|televisao|televisor|televis)\b/],["Áudio",/\b(soundbar|home theater|caixa de som|fone de ouvido|headset|microfone|headphone)\b/],["Games",/\b(console|playstation|xbox|nintendo|videogame|controle gamer|joystick)\b/]
];
const GRUPOS_POR_CATEGORIA = {
 "Eletrodomésticos":["Air Fryer","Lava e Seca","Ar-Condicionado","Cafeteiras","Aspiradores","Geladeiras","Lavadoras","Fornos","Climatização"],
 "Informática e Periféricos":["Notebooks","Monitores","Periféricos","Armazenamento","Componentes","Impressoras","Rede e Conectividade","Tablets"],
 "Celulares e Smartphones":["Smartphones","Acessórios para Celular"],"TV, Áudio e Vídeo":["Televisores","Áudio"],"Games":["Games"]
};
const STOPWORDS = new Set("a ao aos as com da das de do dos e em entre essa esse esta este eu fora foi mais mas na nas no nos o os ou para pela pelas pelo pelos por que se sem sua suas seu seus sob sobre um uma umas uns produto produtos promocao oferta ofertas novo nova original modelo versao cor tamanho bivolt 110v 127v 220v br kit promocional exclusivo condicao especial the and of for with from by".split(" "));
const normalizarTag = valor => semAcentos(valor).replace(/[^a-z0-9]+/g," ").trim().split(/\s+/).filter(token => token && !STOPWORDS.has(token)).join(" ");
function classificarProduto({titulo="",descricao="",categoriaBruta="",marca="",loja=""}={}) {
 const texto=[titulo,descricao].filter(Boolean).join(" "),normalizado=semAcentos(texto);
 const categoria=categorizarProduto(texto,categoriaBruta);
 const permitidos=GRUPOS_POR_CATEGORIA[categoria]||[];
 const grupo=GRUPOS.find(([nome,regra])=>permitidos.includes(nome)&&regra.test(normalizado))?.[0]||"";
 const lojaTokens=new Set(normalizarTag(loja).split(" ").filter(Boolean)),tags=[];
 const add=valor=>{const tag=normalizarTag(valor);if(!tag||STOPWORDS.has(tag)||tags.includes(tag)||tag.split(" ").some(t=>lojaTokens.has(t)))return;tags.push(tag);};
 if(grupo)add(grupo);if(marca)add(marca);
 for(const token of normalizarTag(titulo).split(" ")){if(token.length<3||STOPWORDS.has(token)||lojaTokens.has(token))continue;add(token);if(tags.length>=3)break;}
 return {categoria,grupo,tags:tags.slice(0,3)};
}
function lerTaxonomiaCompacta(registro,dicionarios={}) {
 const g=registro?.[10],t=registro?.[11];
 return {grupo:Number.isInteger(g)&&g>=0?(dicionarios.grupos?.[g]||""):"",tags:Array.isArray(t)?[...new Set(t.map(i=>dicionarios.tags?.[i]).filter(Boolean))].slice(0,3):[]};
}
export {classificarProduto,lerTaxonomiaCompacta};
