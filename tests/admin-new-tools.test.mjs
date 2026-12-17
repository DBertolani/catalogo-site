import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { postPermitidoPeloNicho } from "../functions/api/sync-telegram-channels.js";
import { __test as lomadeeTest } from "../functions/api/lomadee-campaigns.js";

test("modo importar tudo por anunciante ignora palavras permitidas e bloqueadas do filtro global", () => {
  const globalFilter = {
    ativo: true,
    palavras_permitidas: ["smartphone", "celular"],
    palavras_bloqueadas: ["usado"]
  };
  const stores = [{ nome: "Stanley BR", modo_nicho: "importar_tudo", ativo: true }];
  assert.equal(postPermitidoPeloNicho("Copo térmico Stanley usado", globalFilter, stores), true);
  assert.equal(postPermitidoPeloNicho("Copo térmico Stanley", globalFilter, [{ nome: "Stanley BR", modo_nicho: "filtrar_nicho", ativo: true }]), false);
  assert.equal(postPermitidoPeloNicho("Smartphone novo", globalFilter, []), true);
  assert.equal(postPermitidoPeloNicho("Xiaomi 14T Pro", globalFilter, [{ nome: "DL Comércio de Produtos Eletrônicos", dominio: "mibrasil.com.br", modo_nicho: "importar_tudo", ativo: true }]), true);
});

test("gerador rápido mantém os identificadores e canais oficiais de Awin e Lomadee no servidor", async () => {
  const endpoint = await readFile(new URL("../functions/api/quick-affiliate-link.js", import.meta.url), "utf8");
  assert.match(endpoint, /loadJoinedAwinAdvertisers/);
  assert.match(endpoint, /buildAwinLink\(destino, advertiser, "750521", "site_ofertas"\)/);
  assert.match(endpoint, /LOMADEE_TOKEN/);
  assert.match(endpoint, /LOMADEE_CHANNELS\.site/);
  assert.match(endpoint, /magazineadbertolani/);
  assert.match(endpoint, /hotmart/);
});

test("importador de campanhas Lomadee consulta campanhas ativas e grava rascunhos na fila", async () => {
  const endpoint = await readFile(new URL("../functions/api/lomadee-campaigns.js", import.meta.url), "utf8");
  assert.match(endpoint, /\/affiliate\/campaigns/);
  assert.match(endpoint, /PersonalCoupon,GenericCoupon/);
  assert.match(endpoint, /loadActiveAdvertisers/);
  assert.match(endpoint, /saveOfferDrafts/);
  assert.match(endpoint, /LOMADEE_TOKEN/);
  assert.match(endpoint, /LOMADEE_APP_TOKEN/);
  assert.match(endpoint, /LOMADEE_SOURCE_ID/);
  assert.match(endpoint, /organizationIds/);
  assert.match(endpoint, /createCampaignFeatureLink/);
  assert.match(endpoint, /loadExistingIdentities/);
});

test("prévia pública rejeita favicons e mantém fallback absoluto sem alterar JSON-LD", async () => {
  const page = await readFile(new URL("../functions/p/[id].js", import.meta.url), "utf8");
  assert.match(page, /function dominioLogoHd/);
  assert.match(page, /logo\.clearbit\.com/);
  assert.match(page, /https:\/\/ofertasincriveis\.deab\.com\.br\/logo\.png/);
  assert.match(page, /imagemCompartilhavelValida/);
  assert.match(page, /dimensions\.width >= 200/);
  assert.match(page, /application\/ld\+json/);
});

test("endpoint público de nicho expõe apenas configurações não sensíveis para o coletor Awin", async () => {
  const endpoint = await readFile(new URL("../functions/api/public-niche-config.js", import.meta.url), "utf8");
  const sync = await readFile(new URL("../scripts/sync-awin.js", import.meta.url), "utf8");
  const workflow = await readFile(new URL("../.github/workflows/sync-awin.yml", import.meta.url), "utf8");
  assert.match(endpoint, /anunciantes_awin/);
  assert.match(endpoint, /anunciantes_lomadee/);
  assert.match(endpoint, /modo_nicho/);
  assert.match(endpoint, /Cache-Control/);
  assert.match(sync, /NICHO_CONFIG_URL/);
  assert.match(sync, /produtoPermitidoPeloNicho/);
  assert.match(workflow, /api\/public-niche-config/);
});

test("painel apresenta gerador rápido, importação de campanhas e enriquecimento de fotos", async () => {
  const html = await readFile(new URL("../admin.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../admin/admin.js", import.meta.url), "utf8");
  assert.match(html, /Gerador Rápido de Link Afiliado/);
  assert.match(html, /importLomadeeCampaignsButton/);
  assert.match(html, /Enriquecer fotos do catálogo/);
  assert.match(js, /quick-affiliate-link/);
  assert.match(js, /lomadee-campaigns/);
  assert.match(js, /modo_nicho/);
});

test("reimportação do Telegram relê 15 posts sem alterar cursor e preserva deduplicação", async () => {
  const endpoint = await readFile(new URL("../functions/api/sync-telegram-channels.js", import.meta.url), "utf8");
  const admin = await readFile(new URL("../admin/admin.js", import.meta.url), "utf8");
  assert.match(endpoint, /MAX_REIMPORT_POSTS_PER_RUN = 15/);
  assert.match(endpoint, /reimport\s*\?\s*\(await fetchChannelPosts\(username\)\)\.slice\(-Math\.min\(MAX_REIMPORT_POSTS_PER_RUN, remainingPosts\)\)/);
  assert.match(endpoint, /if \(!reimport && lastProcessedId > Number\(channel\.ultimo_post_id \|\| 0\)\)/);
  assert.match(endpoint, /loadRecentTelegramIdentities/);
  assert.match(admin, /até 15 postagens por canal/);
  assert.match(admin, /&reimport=true/);
});

test("rota de campanhas Lomadee e painel tratam respostas JSON e erros HTTP", async () => {
  const endpoint = await readFile(new URL("../functions/api/lomadee-campaigns.js", import.meta.url), "utf8");
  const admin = await readFile(new URL("../admin/admin.js", import.meta.url), "utf8");
  assert.match(endpoint, /export async function onRequest\(context\)/);
  assert.match(endpoint, /Método não permitido/);
  assert.match(endpoint, /return json\(/);
  assert.match(admin, /response\.headers\.get\("content-type"\)/);
  assert.match(admin, /if \(!response\.ok \|\| !result\?\.ok\)/);
  assert.match(admin, /response\.json\(\)/);
  const start = admin.indexOf("async function importLomadeeCampaigns");
  assert.ok(admin.indexOf("response.headers.get(\"content-type\")", start) < admin.indexOf("result = await response.json()", start));
});

test("prévia Open Graph usa somente imagem raster HTTPS e tem logo direto Stanley", async () => {
  const page = await readFile(new URL("../functions/p/[id].js", import.meta.url), "utf8");
  assert.match(page, /domain === "stanley1913.com" \|\| domain === "stanley1913.com.br"/);
  assert.match(page, /Stanley_Horizontal_x320_[^"]+\.webp/);
  assert.ok(page.includes("\\.svg(?:$|[?#])"));
  assert.match(page, /\["image\/jpeg", "image\/png", "image\/webp"\]/);
  assert.match(page, /produto\.logo_url \|\| produto\.logo_anunciante_url/);
});

test("normaliza respostas Lomadee com data em array ou objeto e gera link de cupom por featureId", () => {
  const campaign = { id: "cmp-1", name: "Cupom teste", type: "PersonalCoupon" };
  assert.deepEqual(lomadeeTest.normalizeCampaignRows({ data: [campaign] }), [campaign]);
  assert.deepEqual(lomadeeTest.normalizeCampaignRows({ data: campaign }), [campaign]);
  assert.deepEqual(lomadeeTest.normalizeCampaignRows({ data: { items: [campaign] } }), [campaign]);
  assert.equal(lomadeeTest.isCouponCampaign(campaign), true);
  assert.equal(lomadeeTest.isCouponCampaign({ type: "Offer" }), false);
  assert.equal(lomadeeTest.shortUrlFromChannel([
    { id: "other", shortUrls: ["https://lmdee.link/other"] },
    { id: "site-id", shortUrls: ["https://lmdee.link/site"] }
  ], "site-id"), "https://lmdee.link/site");
});

test("catálogo compartilha o filtro ativo diretamente no WhatsApp sem substituir URLs curtas", async () => {
  const html = await readFile(new URL("../catalogo.html", import.meta.url), "utf8");
  assert.match(html, /id="shareCatalogButton"/);
  assert.match(html, /Compartilhar/);
  assert.match(html, /shareCatalogOnWhatsApp/);
  assert.match(html, /api\.whatsapp\.com\/send\?text=/);
  assert.match(html, /state\.loja/);
  assert.match(html, /state\.categoria/);
  assert.match(html, /https:\/\/ofertasincriveis\.deab\.com\.br\/catalogo/);
  assert.doesNotMatch(html, /id="copyLink"/);
});

test("painel mostra diagnóstico da importação Lomadee sem trocar automaticamente de aba", async () => {
  const html = await readFile(new URL("../admin.html", import.meta.url), "utf8");
  const admin = await readFile(new URL("../admin/admin.js", import.meta.url), "utf8");
  assert.match(html, /id="lomadeeCampaignsStatus"/);
  const start = admin.indexOf("async function importLomadeeCampaigns");
  const end = admin.indexOf("async function importProductByUrl", start);
  const importer = admin.slice(start, end);
  assert.match(importer, /result\.message/);
  assert.match(importer, /result\.imported/);
  assert.match(importer, /lomadeeCampaignsStatus/);
  assert.doesNotMatch(importer, /setTab\("queue"\)/);
});


test("disparo do enriquecimento envia User-Agent e preserva o diagnóstico HTTP 403 do GitHub", async () => {
  const endpoint = await readFile(new URL("../functions/api/reprocess-pending-images.js", import.meta.url), "utf8");
  assert.match(endpoint, /"User-Agent"\s*:\s*"DEAB-Catalogo-Site\/1\.0"/);
  assert.match(endpoint, /Resposta do GitHub:/);
  assert.match(endpoint, /response\.status===403&&!\/user-agent\/i\.test\(detail\)/);
  assert.match(endpoint, /Actions: write/);
});


test("enriquecimento apresenta retorno amigável, URL do workflow e preserva User-Agent/403", async () => {
  const endpoint = await readFile(new URL("../functions/api/reprocess-pending-images.js", import.meta.url), "utf8");
  assert.match(endpoint, /"User-Agent":"DEAB-Catalogo-Site\/1\.0"/);
  assert.match(endpoint, /response\.status===403&&!\/user-agent\/i\.test\(detail\)/);
  assert.match(endpoint, /Resposta do GitHub:/);
  assert.match(endpoint, /workflow_url:WORKFLOW_PAGE_URL/);
  assert.match(endpoint, /Atualização de imagens iniciada em segundo plano/);
  assert.match(endpoint, /Leva cerca de 1 a 2 minutos/);
  const admin = await readFile(new URL("../admin/admin.js", import.meta.url), "utf8");
  assert.match(admin, /button\.disabled = true;\s*button\.textContent = "Iniciando\.\.\."/);
  assert.match(admin, /startImageEnrichmentCooldown\(button, 45\)/);
  assert.match(admin, /target = "_blank"/);
  assert.match(admin, /rel = "noopener noreferrer"/);
  assert.match(admin, /Acompanhar execução/);
});

test("painel separa coleta Telegram/Magalu do enriquecimento e explica a restauração automática", async () => {
  const html = await readFile(new URL("../admin.html", import.meta.url), "utf8");
  assert.match(html, /Coleta Telegram \/ Magalu/);
  assert.match(html, /Atualização de imagens do catálogo/);
  assert.match(html, /executa a restauração Magalu automaticamente/);
  assert.match(html, /id="imageEnrichmentStatus"/);
});

test("painel contém cadastro manual de logos com formatos e limite explícitos", async () => {
  const html = await readFile(new URL("../admin.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../admin/admin.js", import.meta.url), "utf8");
  assert.match(html, /Logos das lojas \(fallback\)/);
  assert.match(html, /PNG \(recomendado\), JPG\/JPEG ou WebP, até/);
  assert.match(html, /Não aceitos:[\s\S]*SVG, ICO, AVIF, GIF, base64/);
  assert.match(html, /storeLogoApply/);
  assert.match(js, /api\/store-logos/);
  assert.match(js, /validateStoreLogoFile/);
  assert.match(js, /Não foi possível carregar a prévia/);
});
