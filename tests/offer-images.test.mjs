import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { __test } from "../functions/_utils/offer-images.js";
import { __test as enrichTest } from "../scripts/enrich-offer-images.mjs";

test("limpa ruídos promocionais do título do produto", () => {
  assert.equal(__test.cleanProductTitle("LANÇAMENTO: Robot Vacuum S40C", "Xiaomi"), "Xiaomi Robot Vacuum S40C");
  assert.equal(__test.cleanProductTitle("PROMOÇÃO: Redmi A3 128GB por R$ 919,99 à vista", "Xiaomi"), "Redmi A3 128GB");
  assert.equal(__test.cleanProductTitle("10% OFF: Fone Bluetooth por R$ 99,90 sem juros 2026.12"), "Fone Bluetooth");
  assert.equal(enrichTest.cleanTitle("OFERTA: Redmi A3 128GB"), "Redmi A3 128GB");
  assert.equal(enrichTest.cleanTitle("15% OFF: LANÇAMENTO: Smart Band 10"), "Smart Band 10");
});
test("mapeia apenas aliases exatos e não associa Moto BR à Motorola", () => {
  assert.equal(__test.domainFor("Motorola"), "motorola.com.br");
  assert.equal(__test.domainFor("Moto BR"), "");
  assert.equal(__test.domainFor("Malwee"), "malwee.com.br");
  assert.equal(__test.domainFor("Mi Brasil"), "mi.com");
  assert.equal(__test.domainFor("Moto BR Oficial"), "");
  assert.equal(__test.detectAdvertiser({titulo:"Robot Vacuum Xiaomi"}).domain, "");
  assert.equal(__test.detectAdvertiser({anunciante:"Moto BR"}).domain, "");
  assert.equal(__test.detectAdvertiser({targetUrl:"https://lmdee.link/click"}).domain, "");
});
test("descarta favicon Google, SVG e imagens genéricas", () => {
  assert.equal(__test.generic("https://t3.gstatic.com/faviconV2?size=256"), true);
  assert.equal(__test.generic("https://loja.com.br/assets/logo.png"), false);
  assert.equal(__test.generic("https://ofertasincriveis.deab.com.br/logo.png"), true);
});
test("rota Pages só dispara o workflow, sem parse ou busca de imagens", async () => {
  const source = await readFile(new URL("../functions/api/reprocess-pending-images.js", import.meta.url), "utf8");
  assert.match(source, /GITHUB_WORKFLOW_TOKEN/);
  assert.match(source, /actions\/workflows\/enrich-offer-images\.yml\/dispatches/);
  assert.doesNotMatch(source, /resolvePendingOfferImage|JSON\.parse|fetchChannelPosts|tgme_widget_message_photo_wrap/);
});
test("enriquecedor Node usa secrets já existentes e só grava imagem_url", async () => {
  const source = await readFile(new URL("../scripts/enrich-offer-images.mjs", import.meta.url), "utf8");
  assert.match(source, /SUPABASE_SERVICE_KEY/);
  assert.match(source, /LOMADEE_API_KEY/);
  assert.match(source, /imagem_origem === "telegram_post"/);
  assert.match(source, /manualLogos/);
  assert.match(source, /tgme_widget_message_photo_wrap/);
  assert.match(source, /}, 8000\)/);
  assert.match(source, /ofertas_fila/);
  assert.match(source, /ofertas/);
});
test("workflow tem schedule de 6 horas, dispatch, force_recheck, dry_run e concorrência", async () => {
  const source = await readFile(new URL("../.github/workflows/enrich-offer-images.yml", import.meta.url), "utf8");
  assert.match(source, /workflow_dispatch/);
  assert.match(source, /force_recheck/);
  assert.match(source, /0 \*\/6 \* \* \*/);
  assert.match(source, /dry_run/);
  assert.match(source, /concurrency:/);
});
test("miniaturas publicadas recebem imagem da oferta, no-referrer e fallback", async () => {
  const source = await readFile(new URL("../admin/admin.js", import.meta.url), "utf8");
  assert.match(source, /preferredOfferImage\(row, publicRow, queueRow\)/);
  assert.match(source, /queueByOrigin\.get/);
  assert.match(source, /referrerPolicy = "no-referrer"/);
  assert.match(source, /Imagem indisponível/);
  assert.doesNotMatch(source, /maxBatches|skipIds/);
});

test("preserva fotos reais mlcdn e Telegram contra logo de loja ou fallback", () => {
  const magaluLogo = "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical_fundo_claro.png";
  for (const old of [
    "https://a-static.mlcdn.com.br/470x352/produto/loja/123/foto.jpeg",
    "https://cdn4.telesco.pe/file/telegram-photo.jpg"
  ]) {
    assert.equal(enrichTest.healthyExistingImage(old), true);
    assert.equal(enrichTest.canReplaceImage(old, magaluLogo, "official_store_logo"), false);
    assert.equal(enrichTest.canReplaceImage(old, "https://ofertasincriveis.deab.com.br/logo.png", "deab_fallback"), false);
  }
});
test("bloqueia catalog_product quando o anunciante é de outra loja", () => {
  const item = { titulo: "Ar Condicionado Electrolux Inverter 12000 BTU", anunciante: "Carrefour" };
  assert.equal(enrichTest.scoreProduct(item, "Ar Condicionado Electrolux Inverter 12000 BTU", "Magazine Luiza"), 0);
  assert.equal(enrichTest.healthyExistingImage("https://carrefourbr.vtexassets.com/produto.jpg", "Magazine Luiza"), false);
  assert.equal(enrichTest.sameAdvertiser("Magazine Luiza", "magazineluiza.com.br"), true);
});
test("bloqueia catalog_product para cupom, outlet e campanhas genéricas", () => {
  const item = { titulo: "Camiseta Malwee Algodão", anunciante: "Malwee" };
  for (const title of ["Outlet Malwee Até 50% OFF", "6% de desconto no site todo com o uso do cupom", "Cupom 10% OFF", "Seleção Ofertas Magalu"]) {
    assert.equal(enrichTest.genericOfferTitle(title), true);
    assert.equal(enrichTest.scoreProduct(item, title, "Malwee"), 0);
  }
});
test("identifica domínio de DL Comercio e Gazin sem inferir pelo título", () => {
  assert.equal(enrichTest.sameAdvertiser("Dl Comercio E Industria De Produtos Eletronicos Lt", "Xiaomi"), true);
  assert.equal(enrichTest.sameAdvertiser("Gazin", "gazin.com.br"), true);
  assert.equal(enrichTest.sameAdvertiser("", "Gazin"), false);
});
test("script de rollback exige compare-and-swap e só aceita fotos antigas mlcdn/Telegram", async () => {
  const source = await readFile(new URL("../scripts/restore-regressed-offer-images.mjs", import.meta.url), "utf8");
  assert.match(source, /a-static\.mlcdn\.com\.br/);
  assert.match(source, /telesco\.pe/);
  assert.match(source, /imagem_url.*eq\./);
  assert.match(source, /--apply/);
  assert.match(source, /faviconV2/);
});


test("Moto BR rejeita qualquer imagem ou anunciante associado à Motorola", () => {
  const motorolaUrl = "https://brmotorolanew.vtexassets.com/assets/logo-motorola.png";
  const motobrImage = "https://motobr.com.br/assets/logo-motobr.png";
  assert.equal(enrichTest.domainForAdvertiser("Moto BR"), "motobr.com.br");
  assert.equal(enrichTest.sameAdvertiser("Moto BR", "www.motobr.com.br"), true);
  assert.equal(enrichTest.imageCompatibleForAdvertiser(motorolaUrl, "Moto BR"), false);
  assert.equal(enrichTest.imageCompatibleForAdvertiser("https://cdn.example/logo.png", "Moto BR", "Motorola Brasil"), false);
  assert.equal(enrichTest.healthyExistingImage(motorolaUrl, "Moto BR"), false);
  assert.equal(enrichTest.canReplaceImage(motorolaUrl, motobrImage, "official_store_logo", "Moto BR"), true);
  assert.equal(enrichTest.canReplaceImage(motobrImage, motorolaUrl, "official_store_logo", "Moto BR"), false);
});

test("logo Influenciador Magalu é mantido em link geral, mas não bloqueia busca para produto específico", () => {
  const logo = "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical_fundo_claro_b8389d7363.png";
  const product = {
    rede: "magalu", origem_chave: "magalu:prod:hga0h2478j",
    titulo: "Cortina Manuella Para Varão 2,60x3,40m",
    url_afiliado: "https://www.magazinevoce.com.br/magazineadbertolani/p/hga0h2478j/"
  };
  const generalStore = {
    rede: "magalu", origem_chave: "magalu:vitrine:cupons",
    titulo: "Seleção Magalu", badge: "Vitrine Magalu",
    url_afiliado: "https://www.magazinevoce.com.br/magazineadbertolani/"
  };
  const telegramPhoto = "https://cdn4.telesco.pe/file/foto-produto.jpg";
  assert.equal(enrichTest.isInfluencerMagaluLogo(logo), true);
  assert.equal(enrichTest.healthyExistingImage(logo, "Magazine Luiza", product), false);
  assert.equal(enrichTest.healthyExistingImage(logo, "Magazine Luiza", generalStore), true);
  assert.equal(enrichTest.canReplaceImage(logo, telegramPhoto, "telegram_post", "Magazine Luiza", product), true);
  assert.equal(enrichTest.exactTelegramUrl({
    texto_bruto: "[Fonte: Telegram @parceiromagaludivulgador/79825]"
  }), "https://t.me/parceiromagaludivulgador/79825");
});

test("logo local só é retornado quando o PNG existe e fica entre banner/foto e fallback DEAB", async () => {
  const root = await mkdtemp(join(tmpdir(), "deab-logos-"));
  const logos = join(root, "assets", "img", "logos");
  const localUrl = "https://ofertasincriveis.deab.com.br/assets/img/logos/xiaomi.png";
  try {
    assert.equal(enrichTest.localLogoSlug("Dl Comercio E Industria De Produtos Eletronicos Lt"), "xiaomi");
    assert.equal(enrichTest.localLogoSlug("Moto BR"), "motobr");
    assert.equal(enrichTest.localLogoSlug("Gazin"), "gazin");
    assert.equal(enrichTest.localLogoSlug("Mobly"), "mobly");
    assert.equal(await enrichTest.localStoreLogo("Dl Comercio E Industria De Produtos Eletronicos Lt", root), "");
    await mkdir(logos, { recursive: true });
    await writeFile(join(logos, "xiaomi.png"), Buffer.from([137, 80, 78, 71]));
    assert.equal(await enrichTest.localStoreLogo("Dl Comercio E Industria De Produtos Eletronicos Lt", root), localUrl);
    assert.equal(enrichTest.imageQuality(localUrl, "local_store_logo"), 2.5);
    assert.equal(enrichTest.imageQuality("https://ofertasincriveis.deab.com.br/logo.png", "deab_fallback"), 1);
    assert.equal(enrichTest.imageQuality("https://cdn4.telesco.pe/file/foto.jpg", "telegram_post"), 3.5);
    assert.equal(enrichTest.canReplaceImage("https://ofertasincriveis.deab.com.br/logo.png", localUrl, "local_store_logo", "Dl Comercio E Industria De Produtos Eletronicos Lt"), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});


test("somente cdn*.telesco.pe recebe checagem HTTP; a-static.mlcdn.com.br é pulado sem requisição", async () => {
  const telegram = "https://cdn1.telesco.pe/file/shopinfo-expirada.jpg";
  const mlcdn = "https://a-static.mlcdn.com.br/470x352/produto/loja/123/foto.jpeg";
  assert.equal(enrichTest.shouldProbeExistingImage(telegram), true);
  assert.equal(enrichTest.shouldProbeExistingImage(mlcdn), false);
  assert.equal(await enrichTest.validateTelegramCdnImage(telegram, async () => new Response(null, { status: 404 })), false);
  assert.equal(await enrichTest.validateTelegramCdnImage(telegram, async () => new Response(null, { status: 403 })), false);
  assert.equal(await enrichTest.validateTelegramCdnImage(telegram, async () => new Response(null, {
    status: 200, headers: { "Content-Type": "image/jpeg" }
  })), true);
  for (const status of [403, 405, 501]) {
    const calls = [];
    const valid = await enrichTest.validateTelegramCdnImage(telegram, async (_url, init) => {
      calls.push(init);
      if (init.method === "HEAD") return new Response(null, { status });
      assert.equal(init.method, "GET");
      assert.equal(init.headers.Range, "bytes=0-0");
      return new Response(null, { status: 206, headers: { "Content-Type": "image/jpeg" } });
    });
    assert.equal(valid, true);
    assert.equal(calls.length, 2);
  }
});
test("logo manual fica abaixo de foto real e telegram_post, mas acima do fallback DEAB e logo local", () => {
  const manual = "https://cdn.loja.com.br/logo.png";
  const product = { titulo: "Oferta Magalu", anunciante: "Magazine Luiza" };
  const telegram = "https://cdn1.telesco.pe/file/post.jpg";
  assert.equal(enrichTest.imageQuality(manual, "manual_store_logo"), 2.75);
  assert.equal(enrichTest.canReplaceImage("https://ofertasincriveis.deab.com.br/logo.png", manual, "manual_store_logo", "Xiaomi"), true);
  assert.equal(enrichTest.canReplaceImage(telegram, manual, "manual_store_logo", "Magazine Luiza", { ...product, imagem_origem: "telegram_post" }), false);
  assert.equal(enrichTest.canReplaceImage("https://a-static.mlcdn.com.br/produto.jpg", manual, "manual_store_logo", "Magazine Luiza", product), false);
  assert.equal(enrichTest.imageQuality("https://ofertasincriveis.deab.com.br/assets/img/logos/xiaomi.png", "local_store_logo"), 2.5);
});


test("logo manual com caminho logo.png é aceito e bloqueio Motorola continua ativo para Moto BR", () => {
  const row = {
    anunciante_chave: "dl-comercio-xiaomi",
    anunciante_nome: "Dl Comercio E Industria De Produtos Eletronicos Lt",
    logo_url: "https://cdn.loja.com.br/logo.png"
  };
  assert.equal(enrichTest.manualStoreLogo("Dl Comercio E Industria De Produtos Eletronicos Lt", [row]), row.logo_url);
  assert.equal(enrichTest.manualStoreLogo("Moto BR", [{
    anunciante_chave: "moto-br", anunciante_nome: "Moto BR",
    logo_url: "https://motorola.com.br/logo.png"
  }]), "");
});

test("logo_influ_magalu não é foto de produto em Magalu, mas continua saudável para vitrine", () => {
  const logo = "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical.png";
  const product = {
    rede: "magalu", codigo_externo: "cab2d05h2f",
    titulo: "Jogo de Panelas com Cuscuzeira 10 Peças Antiaderente Teflon Dolce Chocolate Tampa de Vidro",
    url_afiliado: "https://www.magazinevoce.com.br/magazineadbertolani/p/cab2d05h2f/"
  };
  const general = { rede: "magalu", badge: "Vitrine Magalu", titulo: "Seleção Ofertas Magalu" };
  assert.equal(enrichTest.isProductSpecificMagalu(product), true);
  assert.equal(enrichTest.healthyExistingImage(logo, "Magazine Luiza", product), false);
  assert.equal(enrichTest.healthyExistingImage(logo, "Magazine Luiza", general), true);
  assert.equal(enrichTest.genericOfferTitle(product.titulo), false);
  assert.ok(enrichTest.scoreProduct({ titulo: product.titulo, anunciante: "Magazine Luiza" }, product.titulo, "Magazine Luiza") > 0.9);
});

test("telegramPhoto extrai tgme_widget_message_photo_wrap com blured, classes extras e aspas simples", () => {
  for (const id of [79831, 79832, 79833, 79834]) {
    const expected = "https://cdn1.telesco.pe/file/post-" + id + ".jpg";
    const html = "<a class=\"tgme_widget_message_photo_wrap blured token-a token-b\" href=\"https://t.me/parceiromagaludivulgador/" + id + "\" style=\"width:446px;background-image:url('" + expected + "')\"></a>";
    assert.equal(enrichTest.telegramPhoto(html, "https://t.me/parceiromagaludivulgador/" + id), expected);
  }
});

test("Magalu produto específico ignora og:image logo e tenta Telegram antes do catálogo", async () => {
  const originalFetch = globalThis.fetch;
  const logo = "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical.png";
  const telegram = "https://cdn1.telesco.pe/file/post-79833.jpg";
  const productUrl = "https://www.magazinevoce.com.br/magazineadbertolani/p/geac7f167j/";
  const row = {
    rede: "magalu", codigo_externo: "geac7f167j",
    titulo: "Kit 3 Loreal Elseve Óleo Extraordinário Brilho Nutrição",
    url_afiliado: productUrl, texto_bruto: "[Fonte: Telegram @parceiromagaludivulgador/79833]",
    imagem_url: logo, imagem_origem: "pagina_oferta"
  };
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, method: init.method || "GET", headers: init.headers || {} });
    if (url === productUrl) return new Response('<meta property="og:image" content="' + logo + '">', {
      status: 200, headers: { "Content-Type": "text/html" }
    });
    if (url.startsWith("https://t.me/parceiromagaludivulgador/79833?embed=1")) {
      return new Response("<a class=\"tgme_widget_message_photo_wrap blured token-a\" href=\"https://t.me/parceiromagaludivulgador/79833\" style=\"width:446px;background-image:url('" + telegram + "')\"></a>", {
        status: 200, headers: { "Content-Type": "text/html" }
      });
    }
    if (url === telegram && init.method === "HEAD") return new Response(null, { status: 403 });
    if (url === telegram && init.method === "GET") return new Response(null, {
      status: 206, headers: { "Content-Type": "image/jpeg" }
    });
    throw new Error("Requisição inesperada: " + url + " " + (init.method || "GET"));
  };
  try {
    const result = await enrichTest.resolve(row, {
      products: [{ titulo: row.titulo, anunciante: "Magazine Luiza", imagem_url: "https://a-static.mlcdn.com.br/produto-real.jpg" }],
      offers: [], manualLogos: [], lomadee: { brands: [], campaigns: [] }
    });
    assert.equal(result.stage, "telegram_post");
    assert.equal(result.url, telegram);
    assert.ok(calls.some(call => call.url === telegram && call.method === "GET" && call.headers.Range === "bytes=0-0"));
    assert.ok(result.diagnostics.some(item => /HEAD 403.*GET Range 206 image\/jpeg/.test(item)));
  } finally { globalThis.fetch = originalFetch; }
});

test("Magalu Kit usa catalog_product após Telegram sem foto e sem falso bloqueio por Chocolate", async () => {
  const originalFetch = globalThis.fetch;
  const logo = "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical.png";
  const productPhoto = "https://a-static.mlcdn.com.br/470x352/jogo-panelas/produto/123/foto.jpeg";
  const productUrl = "https://www.magazinevoce.com.br/magazineadbertolani/p/cab2d05h2f/";
  const title = "Jogo de Panelas com Cuscuzeira 10 Peças Antiaderente Teflon Dolce Chocolate Tampa de Vidro - Alumínio Marcolar";
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url === productUrl) return new Response('<meta property="og:image" content="' + logo + '">', {
      status: 200, headers: { "Content-Type": "text/html" }
    });
    if (url.startsWith("https://t.me/parceiromagaludivulgador/79831?embed=1")) {
      return new Response("<html><body>sem foto neste embed</body></html>", {
        status: 200, headers: { "Content-Type": "text/html" }
      });
    }
    if (url === productPhoto && init.method === "HEAD") return new Response(null, {
      status: 200, headers: { "Content-Type": "image/jpeg" }
    });
    throw new Error("Requisição inesperada: " + url + " " + (init.method || "GET"));
  };
  try {
    const result = await enrichTest.resolve({
      rede: "magalu", anunciante: "Magazine Luiza", codigo_externo: "cab2d05h2f", titulo: title,
      url_afiliado: productUrl, texto_bruto: "[Fonte: Telegram @parceiromagaludivulgador/79831]",
      imagem_url: logo, imagem_origem: "pagina_oferta"
    }, {
      products: [{ titulo: title, anunciante: "Magazine Luiza", imagem_url: productPhoto }],
      offers: [], manualLogos: [], lomadee: { brands: [], campaigns: [] }
    });
    assert.equal(result.stage, "catalog_product");
    assert.equal(result.url, productPhoto);
  } finally { globalThis.fetch = originalFetch; }
});


test("matching estrito normaliza prefixos e rejeita modelo/versão ou categoria incompatível", () => {
  const candidateNote15 = {
    titulo: "Smartphone Xiaomi Redmi Note 15 5G 256GB",
    marca: "Xiaomi", anunciante: "Carrefour BR", categoria: "Celulares e Smartphones",
    imagem_url: "https://carrefourbr.vtexassets.com/arquivos/ids/208812256/image-0.jpg"
  };
  const note13 = "PROMOÇÃO: Compre um Redmi Note 13 e ganhe um Fone Bluetooth";
  assert.equal(enrichTest.cleanTitle(note13), "Compre um Redmi Note 13 e ganhe um Fone Bluetooth");
  assert.equal(enrichTest.modelSignature(note13), "redmi-note-13");
  assert.equal(enrichTest.scoreProduct(candidateNote15, note13, "Dl Comercio E Industria De Produtos Eletronicos Lt", { marca: "Xiaomi" }), 0);
  const poco = { titulo: "Smartphone Xiaomi Poco X8 Pro 5G", marca: "Xiaomi", anunciante: "Carrefour BR", categoria: "Celulares e Smartphones" };
  assert.equal(enrichTest.scoreProduct(poco, "Lançamento: Pulseira Inteligente Xiaomi Smart Band 10", "Dl Comercio E Industria De Produtos Eletronicos Lt", { marca: "Xiaomi" }), 0);
  const pad2 = { titulo: "Tablet Xiaomi Redmi Pad 2 Wi-fi", marca: "Xiaomi", anunciante: "Carrefour BR", categoria: "Celulares e Smartphones" };
  assert.equal(enrichTest.scoreProduct(pad2, "Lançamento: Tablet Redmi Pad 2 Wi-Fi", "Dl Comercio E Industria De Produtos Eletronicos Lt", { marca: "Xiaomi" }), 1);
  const wrongCategory = { ...pad2, categoria: "Higiene e Cuidados Pessoais" };
  assert.equal(enrichTest.scoreProduct(wrongCategory, "Lançamento: Tablet Redmi Pad 2 Wi-Fi", "Dl Comercio E Industria De Produtos Eletronicos Lt", { marca: "Xiaomi" }), 0);
});

test("categorias e marca do produto permitem buscar produto específico de qualquer anunciante", () => {
  assert.equal(enrichTest.productCategory("Sabão Líquido Omo Ciclo Rápido 1.4L"), "limpeza");
  assert.equal(enrichTest.isProductSpecificTitle("Sabão Líquido Omo Ciclo Rápido 1.4L", "Carrefour"), true);
  assert.equal(enrichTest.brandIdentity({ anunciante: "Dl Comercio E Industria De Produtos Eletronicos Lt" }, "Robot Vacuum S40C"), "xiaomi");
  assert.equal(enrichTest.brandIdentity({ anunciante: "Carrefour BR" }, "Produto sem marca identificável"), "");
});

test("página de destino precisa confirmar o produto e rejeita URL de coleção", () => {
  const row = { titulo: "Sabão Líquido Omo Ciclo Rápido 1.4L", categoria: "Limpeza" };
  const collection = { url: "https://www.carrefour.com.br/colecao/limpeza", html: "<title>Produtos de limpeza Carrefour</title>" };
  const product = { url: "https://www.carrefour.com.br/produto/sabao-liquido-omo-ciclo-rapido-14l", html: "<title>Sabão Líquido Omo Ciclo Rápido 1.4L</title>" };
  assert.equal(enrichTest.destinationProductMatches(collection, row), false);
  assert.equal(enrichTest.destinationProductMatches(product, row), true);
});

test("bloqueia campanhas genéricas Malwee, Bota Fora e Seleção antes de buscar foto de produto", () => {
  const candidate = { titulo: "Camiseta Malwee Algodão", anunciante: "Malwee", imagem_url: "https://malwee.vtexassets.com/produto.jpg" };
  for (const title of ["Outlet Infantil - Até 50% OFF", "Outlet Malwee", "Outlet Malwee - Até 50% OFF", "Bota Fora Malwee", "Seleção Ofertas Magalu", "Malwee Kids - Desconto nos Combos!", "Ganhe uma garrafa térmica em compras acima de R$ 559"]) {
    assert.equal(enrichTest.genericOfferTitle(title), true, title);
    assert.equal(enrichTest.scoreProduct(candidate, title, "Malwee"), 0, title);
  }
  assert.equal(enrichTest.isGenericCampaignPageImage(
    { titulo: "Outlet Malwee - Até 50% OFF" },
    "https://malwee.vtexassets.com/assets/vtex.file-manager-graphql/images/campanha.png"
  ), true);
});

test("logo manual não bloqueia nova busca para produto específico e permanece em campanha genérica", () => {
  const logo = "https://encrypted-tbn0.gstatic.com/images?q=logo-xiaomi";
  const logos = [{ anunciante_chave: "dl-comercio-e-industria-de-produtos-eletronicos-lt", anunciante_nome: "Dl Comercio E Industria De Produtos Eletronicos Lt", nome_amigavel: "Xiaomi BR", logo_url: logo }];
  const product = { anunciante: "Dl Comercio E Industria De Produtos Eletronicos Lt", titulo: "PROMOÇÃO: Redmi A3 128GB por R$ 919,99", imagem_url: logo, imagem_origem: "logo_anunciante" };
  const campaign = { anunciante: "Dl Comercio E Industria De Produtos Eletronicos Lt", titulo: "Natal 2026 - Ofertas Selecionadas", imagem_url: logo, imagem_origem: "logo_anunciante" };
  assert.equal(enrichTest.shouldRecheckManualStoreLogo(product, logos), true);
  assert.equal(enrichTest.shouldRecheckManualStoreLogo(campaign, logos), false);
  assert.equal(enrichTest.canReplaceImage(logo, "https://mibrasil.com.br/produto-redmi-a3.jpg", "destination_page", product.anunciante, { __manualStoreLogo: true }), true);
});

test("Lomadee mediaKit.banners e organizationId são reconhecidos", () => {
  const banner = "https://cdn.lomadee.com.br/offer/banner-350x350.png";
  const campaign = { organizationId: "org-xiaomi", mediaKit: { banners: [banner] } };
  const brand = { id: "org-xiaomi", name: "Dl Comercio E Industria De Produtos Eletronicos Lt" };
  assert.deepEqual(enrichTest.imageFields(campaign), [banner]);
  assert.equal(enrichTest.campaignMatchesBrand(campaign, brand, { anunciante: brand.name }), true);
});

test("enriquecimento espelha imagem melhor em ofertas_curadas com compare-and-swap", async () => {
  const oldLogo = "https://t3.gstatic.com/faviconV2?url=https://malwee.com.br";
  const curated = { id: "curada-1", origem_chave: "lomadee:hash:1", imagem_url: oldLogo, imagem_tipo: "logo_anunciante" };
  const offer = { id: "oferta-1", origem_chave: "lomadee:hash:1", link_afiliado: "https://lmdee.link/abc" };
  assert.deepEqual(enrichTest.curatedMatches(offer, [curated]), [curated]);
  assert.equal(enrichTest.canMirrorCuratedImage(curated, "https://cdn.lomadee.com.br/banner-350x350.png", "lomadee_api_banner", "Malwee"), true);
  assert.equal(enrichTest.curatedImageType("lomadee_api_banner"), "promocao");
  assert.equal(enrichTest.canMirrorCuratedImage({ ...curated, imagem_tipo: "logo_deab" }, oldLogo, "catalog_product", "Malwee"), true);
  const calls = [];
  await enrichTest.updateCuratedImage(curated, "https://cdn.lomadee.com.br/banner-350x350.png", "lomadee_api_banner", {
    baseUrl: "https://supabase.example", apiKey: "test-key",
    fetchImpl: async (url, init) => { calls.push({ url: String(url), init }); return new Response(null, { status: 204 }); }
  });
  assert.equal(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.equal(url.searchParams.get("id"), "eq.curada-1");
  assert.equal(url.searchParams.get("imagem_url"), "eq." + oldLogo);
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    imagem_url: "https://cdn.lomadee.com.br/banner-350x350.png",
    imagem_tipo: "promocao", enquadramento_imagem: "contain"
  });
});


test("espelhamento preserva foto real Carrefour compatível e substitui falso positivo", () => {
  const realPhoto = {
    id: "curada-foto-real",
    imagem_url: "https://carrefourbr.vtexassets.com/arquivos/ids/199370322/image-0.jpg",
    imagem_tipo: "logo_deab",
    __catalogImageMismatch: false
  };
  const manualLogo = "https://encrypted-tbn0.gstatic.com/images?q=logo-xiaomi";
  assert.equal(enrichTest.canMirrorCuratedImage(realPhoto, manualLogo, "manual_store_logo", "Xiaomi"), false);
  assert.equal(enrichTest.canMirrorCuratedImage({
    ...realPhoto,
    imagem_url: "https://carrefourbr.vtexassets.com/arquivos/ids/214946556/image-0.jpg",
    __catalogImageMismatch: true
  }, "https://cdn.lomadee.com.br/redmi-smartband10.jpg", "lomadee_api_banner", "Xiaomi"), true);
});


test("banners Lomadee só são associados à campanha exata por offer_id ou título", async () => {
  assert.equal(enrichTest.shouldUseLomadeeBanner({ anunciante: "Malwee", titulo: "Camiseta Malwee Algodão" }, true), false);
  assert.equal(enrichTest.shouldUseLomadeeBanner({ anunciante: "Dl Comercio E Industria De Produtos Eletronicos Lt", titulo: "Natal - Ofertas Selecionadas" }, false), false);
  assert.equal(enrichTest.shouldUseLomadeeBanner({ anunciante: "Malwee", titulo: "Outlet Malwee - Até 50% OFF" }, false), true);
  const exact = { id: "offer-ganhe-559", organizationId: "malwee-org", name: "Ganhe uma garrafa térmica em compras acima de R$ 559", mediaKit: { banners: ["https://cdn.lomadee.com.br/offer/ganhe/banner.png"] } };
  const sibling = { id: "offer-kids", organizationId: "malwee-org", name: "Malwee Kids - Desconto nos Combos!", mediaKit: { banners: ["https://cdn.lomadee.com.br/offer/kids/banner.png"] } };
  assert.equal(enrichTest.campaignMatchesOffer(exact, { titulo: exact.name }), true);
  assert.equal(enrichTest.campaignMatchesOffer(sibling, { titulo: exact.name }), false);
  assert.equal(enrichTest.campaignMatchesOffer(exact, { offer_id: "offer-ganhe-559", titulo: "Título divergente" }), true);
  assert.equal(enrichTest.campaignMatchesOffer(exact, { offer_id: "outro-id", titulo: exact.name }), false);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 200, headers: { "content-type": "image/png" } });
  try {
    const brand = { id: "malwee-org", name: "Malwee" };
    const lomadee = { brands: [brand], campaigns: [sibling, exact] };
    assert.equal(await enrichTest.fromLomadee({ anunciante: "Malwee", titulo: exact.name }, lomadee, []), exact.mediaKit.banners[0]);
    assert.equal(await enrichTest.fromLomadee({ anunciante: "Malwee", titulo: "Outlet Malwee - Até 50% OFF" }, lomadee, []), "");
  } finally { globalThis.fetch = originalFetch; }
});

test("imagem de produto Carrefour não é descartada por metadado logo_deab e é corrigida em ofertas_curadas", () => {
  const image = "https://carrefourbr.vtexassets.com/arquivos/ids/199370322/image-0.jpg";
  const row = { origem_chave: "lomadee:hash:redmi-pad-2", imagem_url: image, titulo: "Lançamento: Tablet Redmi Pad 2 Wi-Fi" };
  const curated = { id: "curada-pad-2", origem_chave: row.origem_chave, imagem_url: image, imagem_tipo: "logo_deab" };
  assert.equal(enrichTest.isKnownProductPhoto(image), true);
  assert.equal(enrichTest.isCuratedPhotoMisclassified(row, [curated]), true);
  assert.equal(enrichTest.canMirrorCuratedImage(curated, image, "catalog_product", "Xiaomi"), true);
});
test("imagem antiga de campanha Malwee pode ser substituída por logo/banner validado", () => {
  const old = "https://malwee.vtexassets.com/assets/vtex.file-manager-graphql/images/campanha.png";
  const logo = "https://encrypted-tbn0.gstatic.com/images?q=logo-malwee";
  const row = { __genericCampaignImage: true };
  assert.equal(enrichTest.isGenericCampaignPageImage({ titulo: "Outlet Malwee - Até 50% OFF" }, old), true);
  assert.equal(enrichTest.canReplaceImage(old, logo, "manual_store_logo", "Malwee", row), true);
});
test("campanha genérica Malwee rejeita foto de Telegram e usa banner/logo", async () => {
  const originalFetch = globalThis.fetch;
  const photo = "https://cdn1.telesco.pe/file/malwee-campaign-photo.jpg";
  globalThis.fetch = async input => {
    const url = String(input);
    if (url.startsWith("https://t.me/ofertaslomadee/21166?embed=1")) {
      const html = '<a class="tgme_widget_message_photo_wrap" style="background-image:url(' + "'" + photo + "'" + ')"></a>';
      return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
    }
    throw new Error("Requisição inesperada: " + url);
  };
  try {
    assert.equal(enrichTest.isGenericCampaignPageImage(
      { titulo: "Malwee: Outlet" },
      "https://malwee.vtexassets.com/arquivos/ids/1435323/1000085001_02143_1.jpg"
    ), true);
    const result = await enrichTest.fromTelegram({
      anunciante: "Malwee", titulo: "Malwee: Outlet",
      texto_bruto: "https://t.me/ofertaslomadee/21166"
    }, []);
    assert.equal(result, "");
  } finally { globalThis.fetch = originalFetch; }
});
test("logo manual configurada substitui favicon genérico curado mesmo com qualidade nominal igual", () => {
  const old = "https://t3.gstatic.com/faviconV2?url=https://malwee.com.br&size=256";
  const manual = "https://encrypted-tbn0.gstatic.com/images?q=logo-malwee";
  assert.equal(enrichTest.canMirrorCuratedImage({ imagem_url: old, imagem_tipo: "logo_anunciante" }, manual, "manual_store_logo", "Malwee"), true);
});
test("produto específico com favicon antigo curado permite rechecagem da logo manual", () => {
  const row = { anunciante: "Dl Comercio E Industria De Produtos Eletronicos Lt", titulo: "LANÇAMENTO: Robot Vacuum S40C", imagem_url: "https://t3.gstatic.com/faviconV2?url=https://mi.com&size=256", origem_chave: "lomadee:hash:robot-vacuum" };
  const curated = [{ origem_chave: row.origem_chave, imagem_url: row.imagem_url, imagem_tipo: "logo_anunciante" }];
  const logos = [{ anunciante_nome: row.anunciante, nome_amigavel: "Xiaomi BR", logo_url: "https://encrypted-tbn0.gstatic.com/images?q=xiaomi" }];
  assert.equal(enrichTest.shouldRecheckManualStoreLogo(row, logos, curated), true);
});


test("PATCH de ofertas_fila usa exclusivamente os 8 valores reais da constraint", () => {
  const allowed = [
    "upload_admin", "link_colado", "pagina_oferta", "logo_anunciante",
    "logo_deab", "nenhuma", "capa_vitrine", "telegram_post"
  ];
  assert.deepEqual(enrichTest.QUEUE_IMAGE_ORIGINS, allowed);
  const stages = {
    lomadee_api_banner: "capa_vitrine",
    catalog_product: "pagina_oferta",
    destination_page: "pagina_oferta",
    manual_store_logo: "logo_anunciante",
    official_store_logo: "logo_anunciante",
    local_store_logo: "logo_anunciante",
    deab_fallback: "logo_deab",
    telegram_post: "telegram_post",
    stage_desconhecida: "nenhuma"
  };
  for (const [stage, expected] of Object.entries(stages)) {
    const patch = enrichTest.queueImageMetadata(stage, "cover");
    assert.ok(allowed.includes(patch.imagem_origem), stage);
    assert.equal(patch.imagem_origem, expected, stage);
    assert.ok(["contain", "cover"].includes(patch.enquadramento_imagem), stage);
  }
  assert.equal(enrichTest.queueImageMetadata("catalog_product", "stretch").enquadramento_imagem, "contain");
});
test("logo raster da Camisaria Colombo no CDN da loja é preservado antes do fallback DEAB", async () => {
  const logo = "https://acdn-us.mitiendanube.com/stores/001/colombo/logo-camisaria-colombo.png";
  const diagnostics = [];
  const preserved = await enrichTest.preserveExistingStoreLogo(
    { anunciante: "Camisaria Colombo", imagem_url: logo },
    "Camisaria Colombo",
    diagnostics,
    async (url, init = {}) => {
      assert.equal(url, logo);
      assert.equal(init.method, "HEAD");
      return new Response(null, { status: 200, headers: { "content-type": "image/png" } });
    }
  );
  assert.equal(preserved, logo);
  assert.match(diagnostics.join(" "), /logo raster da própria Camisaria Colombo preservado/);
  assert.equal(await enrichTest.preserveExistingStoreLogo(
    { anunciante: "Camisaria Colombo", imagem_url: "https://acdn-us.mitiendanube.com/stores/001/colombo/banner.png" },
    "Camisaria Colombo",
    [],
    async () => new Response(null, { status: 200, headers: { "content-type": "image/png" } })
  ), "");
});

test("logo_influ_magalu sempre usa contain mesmo com badge Vitrine Magalu e cover", async () => {
  const source = await readFile(new URL("../shared/image-fit.js", import.meta.url), "utf8");
  const sandbox = { window: { location: { origin: "https://ofertasincriveis.deab.com.br" } }, URL };
  vm.runInNewContext(source, sandbox);
  const image = { style: {}, classList: { toggle(name, enabled) { this[name] = enabled; } } };
  const url = "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical.png";
  assert.equal(sandbox.window.DEABImageFit.applyImageFit(image, url, { badge: "Vitrine Magalu", enquadramento_imagem: "cover" }, "cover"), true);
  assert.equal(image.style.objectFit, "contain");
  assert.equal(image.style.padding, "24px");
  assert.equal(image.classList["is-store-logo"], true);
  assert.equal(sandbox.window.DEABImageFit.isLogoImage("https://cdn.example.com/loja.png", { imagem_tipo: "logo_anunciante" }), true);
  assert.equal(sandbox.window.DEABImageFit.isLogoImage("https://cdn.example.com/loja.png", { imagem_tipo: "capa_vitrine", imagem_origem: "logo_anunciante" }), true);
  assert.equal(sandbox.window.DEABImageFit.isLogoImage("https://cdn.example.com/loja.png", { logo_url: "https://cdn.example.com/loja.png" }), true);
});

test("ofertas herda referência Telegram da fila e mantém telegram_post acima de logo fallback", async () => {
  const originalFetch = globalThis.fetch;
  const telegram = "https://cdn1.telesco.pe/file/magalu-vitrine.jpg";
  const rowOferta = {
    id: "oferta-magalu-30", rede: "magalu", anunciante: "Magazine Luiza",
    titulo: "Seleção Ud Magalu — R$ 30 OFF", origem_chave: "magalu:vitrine:30offinflu",
    imagem_url: "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical.png"
  };
  const rowFila = {
    id: "fila-magalu-30", rede: "magalu", anunciante: "Magazine Luiza",
    titulo: rowOferta.titulo, origem_chave: rowOferta.origem_chave,
    texto_bruto: "[Fonte: Telegram @parceiromagaludivulgador/79812]"
  };
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("https://t.me/parceiromagaludivulgador/79812?embed=1")) {
      return new Response('<a class="tgme_widget_message_photo_wrap" style="background-image:url(\'' + telegram + '\')"></a>', {
        status: 200, headers: { "content-type": "text/html" }
      });
    }
    if (url === telegram && init.method === "HEAD") return new Response(null, { status: 200, headers: { "content-type": "image/jpeg" } });
    throw new Error("URL inesperada: " + url);
  };
  try {
    assert.equal(enrichTest.matchingQueueRow(rowOferta, [rowFila]).id, rowFila.id);
    const result = await enrichTest.resolve(rowOferta, {
      queueRows: [rowFila], products: [], offers: [], manualLogos: [],
      lomadee: { brands: [], campaigns: [] }, usedLomadeeBanners: new Map()
    });
    assert.equal(result.stage, "telegram_post");
    assert.equal(result.url, telegram);
    assert.ok(calls.some(url => url.startsWith("https://t.me/parceiromagaludivulgador/79812?embed=1")));
    assert.equal(enrichTest.canMirrorCuratedImage({
      imagem_url: telegram, imagem_tipo: "telegram_post", enquadramento_imagem: "contain"
    }, rowOferta.imagem_url, "manual_store_logo", "Magazine Luiza"), false);
    assert.equal(enrichTest.canReplaceImage(rowOferta.imagem_url, telegram, "telegram_post", "Magazine Luiza"), true);
  } finally { globalThis.fetch = originalFetch; }
});

test("banners Lomadee antigos de campanha irmã são marcados para substituição; banner da campanha exata é preservado", () => {
  const brands = [{ id: "c364d4e3-56e2-4da9-a6ea-195716da559a", name: "Malwee" }];
  const ganhe = {
    id: "6b16ff16fe8d9cd25df254b6", organizationId: brands[0].id,
    name: "Ganhe uma garrafa térmica em compras acima de R$ 559 Validade: até durarem os estoques",
    mediaKit: { banners: ["https://cdn.lomadee.com.br/offer/e27524ff-5a51-4696-9406-905969f5a90d/banners/imagem.png"] }
  };
  const kids = {
    id: "69a052155b90aa51cce43910", organizationId: brands[0].id,
    name: "Malwee Kids - Desconto nos Combos!",
    mediaKit: { banners: [
      "https://cdn.lomadee.com.br/offer/75ac536a-39c4-48b1-917d-665a28559538/banners/imagem%20%2811%29.png",
      "https://cdn.lomadee.com.br/offer/2459ba54-d9f2-4c04-913c-1e3ee69b0a0f/banners/imagem%20%289%29.png",
      "https://cdn.lomadee.com.br/offer/09967cb3-761b-459e-84bd-60d968110cc8/banners/imagem%20%2810%29.png"
    ] }
  };
  const outlet = { id: "689c9377523d22be3ee1fb02", organizationId: brands[0].id, name: "Outlet Malwee - Até 50% OFF", mediaKit: { banners: null } };
  const infantil = { id: "689c934c523d22be3ee1fadb", organizationId: brands[0].id, name: "Outlet Infantil - Até 50% OFF", mediaKit: { banners: null } };
  const lomadee = { brands, campaigns: [ganhe, kids, outlet, infantil] };
  const url = value => "https://cdn.lomadee.com.br/offer/" + value + "/banners/banner.png";
  assert.equal(enrichTest.isLomadeeCampaignImageMismatch({ anunciante: "Malwee", titulo: outlet.name, imagem_url: ganhe.mediaKit.banners[0] }, lomadee), true);
  assert.equal(enrichTest.isLomadeeCampaignImageMismatch({ anunciante: "Malwee", titulo: ganhe.name, imagem_url: kids.mediaKit.banners[2] }, lomadee), true);
  assert.equal(enrichTest.isLomadeeCampaignImageMismatch({ anunciante: "Malwee", titulo: infantil.name, imagem_url: kids.mediaKit.banners[1] }, lomadee), true);
  assert.equal(enrichTest.isLomadeeCampaignImageMismatch({ anunciante: "Malwee", titulo: kids.name, imagem_url: kids.mediaKit.banners[0] }, lomadee), false);
  assert.equal(enrichTest.canReplaceImage(kids.mediaKit.banners[2], ganhe.mediaKit.banners[0], "lomadee_api_banner", "Malwee", { __lomadeeCampaignMismatch: true }), true);
});


test("API pública prioriza Telegram válido da fila sobre logo Magalu sem expor dados internos", async () => {
  const { onRequestGet } = await import("../functions/api/ofertas-curadas.js");
  const originalFetch = globalThis.fetch;
  const telegram = "https://cdn4.telesco.pe/file/magalu-vitrine.jpg";
  const logo = "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical.png";
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    calls.push(url);
    if (url.pathname.endsWith("/ofertas_curadas")) return Response.json([{
      codigo_publico: "oferta-telegram-1", origem_chave: "magalu:vitrine:30off",
      rede: "magalu", anunciante: "Magazine Luiza", titulo: "Oferta Magalu",
      url_destino: "https://www.magazinevoce.com.br/oferta", imagem_url: logo,
      imagem_tipo: "logo_anunciante", enquadramento_imagem: "cover", ativo: true
    }]);
    if (url.pathname.endsWith("/lojas_logos")) return Response.json([]);
    if (url.pathname.endsWith("/config_redes")) return Response.json([]);
    if (url.pathname.endsWith("/ofertas_fila")) return Response.json([{
      origem_chave: "magalu:vitrine:30off", imagem_url: telegram, imagem_origem: "telegram_post",
      texto_bruto: "NÃO PODE SAIR", status: "pendente"
    }]);
    throw new Error("Consulta inesperada: " + url.pathname);
  };
  try {
    const response = await onRequestGet({ env: {
      SUPABASE_URL: "https://project.supabase.co", SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "server-only"
    } });
    const body = await response.json();
    assert.equal(body.itens[0].imagem_url, telegram);
    assert.equal(body.itens[0].imagem_tipo, "telegram_post");
    assert.equal(body.itens[0].enquadramento_imagem, "contain");
    assert.equal(Object.hasOwn(body.itens[0], "texto_bruto"), false);
    assert.equal(JSON.stringify(body).includes("NÃO PODE SAIR"), false);
    const queueCall = calls.find(url => url.pathname.endsWith("/ofertas_fila"));
    assert.ok(queueCall);
    assert.equal(queueCall.searchParams.get("select"), "origem_chave,imagem_url,imagem_origem");
    assert.equal(queueCall.searchParams.get("origem_chave"), 'in.("magalu:vitrine:30off")');
    assert.equal(queueCall.searchParams.get("imagem_origem"), "eq.telegram_post");
  } finally { globalThis.fetch = originalFetch; }
});

test("API pública preserva foto válida e fallback quando não há Telegram válido", async () => {
  const { onRequestGet } = await import("../functions/api/ofertas-curadas.js");
  const originalFetch = globalThis.fetch;
  const productPhoto = "https://cdn.loja.example/produto-800x800.webp";
  const logo = "https://cdn.example.com/logo-influ-magalu.png";
  let fila = [{ origem_chave: "magalu:produto:1", imagem_url: "https://evil.example/post.jpg", imagem_origem: "telegram_post" }];
  let curatedImage = productPhoto;
  let curatedType = "pagina_oferta";
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/ofertas_curadas")) return Response.json([{
      codigo_publico: "oferta-1", origem_chave: "magalu:produto:1", rede: "magalu",
      anunciante: "Magazine Luiza", titulo: "Produto", url_destino: "https://loja.example/p/1",
      imagem_url: curatedImage, imagem_tipo: curatedType, enquadramento_imagem: "cover", ativo: true
    }]);
    if (url.pathname.endsWith("/lojas_logos") || url.pathname.endsWith("/config_redes")) return Response.json([]);
    if (url.pathname.endsWith("/ofertas_fila")) return Response.json(fila);
    throw new Error("Consulta inesperada: " + url.pathname);
  };
  try {
    const invoke = async () => (await (await onRequestGet({ env: {
      SUPABASE_URL: "https://project.supabase.co", SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "server-only"
    } })).json()).itens[0];
    let item = await invoke();
    assert.equal(item.imagem_url, productPhoto);
    assert.equal(item.imagem_tipo, "pagina_oferta");
    assert.equal(item.enquadramento_imagem, "cover");
    curatedImage = logo;
    curatedType = "logo_anunciante";
    fila = [{ origem_chave: "magalu:produto:1", imagem_url: "https://cdn4.telesco.pe/file/valid.jpg", imagem_origem: "telegram_post" }];
    item = await invoke();
    assert.equal(item.imagem_url, "https://cdn4.telesco.pe/file/valid.jpg");
    assert.equal(item.imagem_tipo, "telegram_post");
    assert.equal(item.enquadramento_imagem, "contain");
    fila = [];
    item = await invoke();
    assert.equal(item.imagem_url, logo);
    assert.equal(item.imagem_tipo, "logo_anunciante");
    assert.equal(item.enquadramento_imagem, "contain");
  } finally { globalThis.fetch = originalFetch; }
});
