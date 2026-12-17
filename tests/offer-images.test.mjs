import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { __test } from "../functions/_utils/offer-images.js";
import { __test as enrichTest } from "../scripts/enrich-offer-images.mjs";

test("limpa ruídos promocionais do título do produto", () => {
  assert.equal(__test.cleanProductTitle("LANÇAMENTO: Robot Vacuum S40C", "Xiaomi"), "Xiaomi Robot Vacuum S40C");
  assert.equal(__test.cleanProductTitle("PROMOÇÃO: Redmi A3 128GB por R$ 919,99 à vista", "Xiaomi"), "Redmi A3 128GB");
  assert.equal(__test.cleanProductTitle("10% OFF: Fone Bluetooth por R$ 99,90 sem juros 2026.12"), "Fone Bluetooth");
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
  assert.match(source, /publicRow\?\.imagem_url \|\| row\.imagem_url/);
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
