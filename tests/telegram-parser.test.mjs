import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { parseTelegramMessages, gerarCodigoPublico } from "../admin/telegram-parser.mjs";
import { restHeaders, saveOfferDrafts, fetchChannelPosts, clearPendingTelegramQueue, syncPublishedOffer, extractTelegramWidgetImageFromHtml } from "../functions/_utils/telegram.js";

import { selecionarCanaisTelegram } from "../functions/api/sync-telegram-channels.js";

test("reimportação sem username seleciona todos os canais ativos; sincronização normal mantém o primeiro", () => {
  const channels = [{ username: "canal_um" }, { username: "canal_dois" }, { username: "canal_tres" }];
  assert.deepEqual(selecionarCanaisTelegram(channels), [channels[0]]);
  assert.deepEqual(selecionarCanaisTelegram(channels, "", true), channels);
  assert.deepEqual(selecionarCanaisTelegram(channels, "canal_dois", true), [channels[1]]);
});

test("Awin divide uma mensagem com múltiplas ofertas/cupons em rascunhos separados", () => {
  const message = `[Awin] Lista de ofertas
🔥 Fone JBL Tune 520BT
Loja: Amazon
De R$ 399,90
Por R$ 249,90
Cupom: JBL10
https://amzn.to/produto-jbl
🔥 Cafeteira compacta
Loja: Magalu
De R$ 229,90
Por apenas R$ 159,90
🏷Cupom: CAFE10
https://www.magazinevoce.com.br/cafeteira`;
  const drafts = parseTelegramMessages(message, { now: new Date("2026-12-14T10:00:00-03:00") });
  assert.equal(drafts.length, 2);
  assert.equal(drafts[0].rede, "awin");
  assert.equal(drafts[0].titulo, "Fone JBL Tune 520BT");
  assert.equal(drafts[0].preco_original, 399.9);
  assert.equal(drafts[0].preco_atual, 249.9);
  assert.equal(drafts[0].cupom, "JBL10");
  assert.equal(drafts[1].titulo, "Cafeteira compacta");
  assert.equal(drafts[1].cupom, "CAFE10");
});


test("parser Magalu usa a foto do Telegram como fallback quando não há linha Imagem explícita", () => {
  const photo = "https://cdn1.telesco.pe/file/magalu-post.jpg";
  const [draft] = parseTelegramMessages("[Magalu]\n[Oficial] Influenciador Magalu:\nFone Bluetooth JBL\nCódigo: CK945133A6\nDe R$ 299,90\nPor apenas R$ 199,90\nhttps://www.magazinevoce.com.br/parceiro/p/ck945133a6/", {
    telegramImageUrl: photo
  });
  assert.equal(draft.rede, "magalu");
  assert.equal(draft.tipo, "produto");
  assert.equal(draft.imagem_url, photo);
  assert.equal(draft.imagem_origem, "telegram_post");
});

test("Magalu extrai Código e preço promocional", () => {
  const message = `[Magalu]
Smart TV 50 polegadas 4K
Loja: Magazine Luiza
Código: jjd0a4320b
De R$ 2.499,00
Por apenas R$ 1.899,00
https://www.magazinevoce.com.br/tv`;
  const [draft] = parseTelegramMessages(message);
  assert.equal(draft.rede, "magalu");
  assert.equal(draft.codigo_externo, "jjd0a4320b");
  assert.equal(draft.titulo, "Smart TV 50 polegadas 4K");
  assert.equal(draft.preco_original, 2499);
  assert.equal(draft.preco_atual, 1899);
});

test("Magalu rejeita oferta-62ef309def: parcelamento não é título e home genérica não é produto", () => {
  const message = `[Magalu]
[Oficial] Influenciador Magalu:
em 2x de R$ 72,50 sem juros
Por apenas R$ 144,99
https://www.magazinevoce.com.br/magazineadbertolani/`;
  const drafts = parseTelegramMessages(message, { affiliate_id: "magazineadbertolani" });
  assert.equal(drafts.length, 0, "a origem magalu:hash:e95cd00d97007587bf043eced08dcf9cb5f5776e6319d4365ba936498088fdd1 não deve virar produto individual");
});

test("Magalu ignora linhas isoladas de parcelamento/preço ao escolher o título e mantém URL de produto", () => {
  const message = `[Magalu]
[Oficial] Influenciador Magalu:
em 2x de R$ 72,50 sem juros
R$ 144,99
Fone Bluetooth JBL Tune 520BT
Código: CK945133A6
Por apenas R$ 144,99
https://www.magazinevoce.com.br/magazineadbertolani/p/ck945133a6/`;
  const [draft] = parseTelegramMessages(message, { affiliate_id: "magazineadbertolani" });
  assert.ok(draft);
  assert.equal(draft.titulo, "Fone Bluetooth JBL Tune 520BT");
  assert.equal(draft.tipo, "produto");
  assert.match(draft.url_afiliado, /\/p\/ck945133a6\//i);
});
test("Magalu TOP ITENS sem produto individual vira aviso de categoria", () => {
  const message = `[Magalu]
TOP ITENS:
Confira a seleção de ofertas em eletrodomésticos e informática.
Cupom: TOPDEOFERTAS
https://www.magazinevoce.com.br/top-itens`;
  const [draft] = parseTelegramMessages(message);
  assert.equal(draft.rede, "magalu");
  assert.equal(draft.tipo, "aviso_categoria");
  assert.equal(draft.categoria, "aviso_categoria");
  assert.match(draft.titulo, /TOP ITENS/);
});

test("Lomadee mantém texto promocional e link da mesma postagem em um único rascunho", () => {
  const message = `[Lomadee]
🔥 Kit de cuidados Amakha Paris
Loja: Amakha Paris

De R$ 199,90
Por R$ 129,90
https://lmdee.link/oferta-amakha`;
  const drafts = parseTelegramMessages(message);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].titulo, "Kit de cuidados Amakha Paris");
  assert.equal(drafts[0].anunciante, "Amakha Paris");
  assert.equal(drafts[0].url_original, "https://lmdee.link/oferta-amakha");
  assert.equal(drafts[0].titulo.startsWith("http://") || drafts[0].titulo.startsWith("https://"), false);
});

test('Lomadee interpreta De/Por e "Válido somente hoje!" com a data informada', () => {
  const message = `[Lomadee]
Fritadeira elétrica sem óleo
Loja: Loja Exemplo
De R$ 599,90
Por R$ 399,90
Cupom: HOJE20
Válido somente hoje! 14/12/2026
https://www.exemplo.com/oferta`;
  const [draft] = parseTelegramMessages(message, { now: new Date("2026-12-15T10:00:00-03:00") });
  assert.equal(draft.rede, "lomadee");
  assert.equal(draft.preco_original, 599.9);
  assert.equal(draft.preco_atual, 399.9);
  assert.equal(draft.validade_ate, "2026-12-14");
  assert.equal(draft.cupom, "HOJE20");
});

test("Lomadee usa a data local atual quando a mensagem não traz data explícita", () => {
  const message = `Lomadee
Liquidificador
De R$ 199,90
Por R$ 129,90
Válido somente hoje!
https://loja.exemplo.com/liquidificador`;
  const [draft] = parseTelegramMessages(message, { now: new Date("2026-12-14T10:00:00-03:00") });
  assert.equal(draft.validade_ate, "2026-12-14");
});

test("gera ID público oferta- com exatamente 10 caracteres hexadecimais e resultado estável", async () => {
  const offer = {
    rede: "magalu",
    codigo_externo: "jjd0a4320b",
    titulo: "Smart TV 50 polegadas 4K",
    url_destino: "https://www.magazinevoce.com.br/tv"
  };
  const first = await gerarCodigoPublico(offer, webcrypto);
  const second = await gerarCodigoPublico(offer, webcrypto);
  assert.match(first, /^oferta-[a-f0-9]{10}$/);
  assert.equal(first, second);
});

test("separa URL de imagem e link de afiliado no rascunho", () => {
  const message = `[Awin] Lista de ofertas
Fone bluetooth
Imagem: https://cdn.exemplo.com/fone.webp
Loja: Amazon
Por R$ 89,90
https://amzn.to/fone-afiliado`;
  const [draft] = parseTelegramMessages(message);
  assert.equal(draft.imagem_url, "https://cdn.exemplo.com/fone.webp");
  assert.equal(draft.url_afiliado, "https://amzn.to/fone-afiliado");
});

test("detecta redes diferentes quando mensagens Awin, Magalu e Lomadee são coladas juntas", () => {
  const message = `[Awin] Lista de ofertas
Fone sem fio
Loja: Amazon
Por R$ 99,90
https://amzn.to/fone

[Magalu]
Smart TV
Código: mag123
Por R$ 1.299,00
https://magazinevoce.com.br/tv

[Lomadee]
Liquidificador
Loja: Loja Exemplo
De R$ 199,90
Por R$ 129,90
https://loja.exemplo.com/liquidificador`;
  const drafts = parseTelegramMessages(message, { now: new Date("2026-12-14T10:00:00-03:00") });
  assert.equal(drafts.length, 3);
  assert.deepEqual(drafts.map((item) => item.rede), ["awin", "magalu", "lomadee"]);
  assert.equal(drafts[1].codigo_externo, "mag123");
});

test("usa a data do cabeçalho da mensagem para validade de hoje mesmo em parágrafo separado", () => {
  const message = `[Lomadee]
14/12/2026 08:45

Liquidificador
De R$ 199,90
Por R$ 129,90
Válido somente hoje!
https://loja.exemplo.com/liquidificador`;
  const [draft] = parseTelegramMessages(message, { now: new Date("2026-12-15T10:00:00-03:00") });
  assert.equal(draft.validade_ate, "2026-12-14");
});


test("separa mensagens de redes diferentes sem herdar Awin", () => {
  const message = `[Awin] Lista de ofertas
Fone sem fio
Loja: Amazon
Por R$ 99,90
https://amzn.to/fone

[Oficial] Influenciador Magalu
Smart TV
Código: mag123
Por R$ 1.299,00
https://magazinevoce.com.br/tv

Ofertas Lomadee
🔥 Loja: Loja Exemplo
Liquidificador
De R$ 199,90
Por R$ 129,90
https://loja.exemplo.com/liquidificador`;
  const drafts = parseTelegramMessages(message);
  assert.deepEqual(drafts.map((item) => item.rede), ["awin", "magalu", "lomadee"]);
});

test("Mercado Livre divide ofertas relâmpago Pix em rascunhos individuais", () => {
  const message = `Afiliados e Criadores Mercado Livre Brasil
🔥 Fone Bluetooth
De R$ 199,90 por R$ 99,90 no Pix
🔗 https://mercadolivre.com/sec/fone
🔥 Smart TV 50 polegadas
De R$ 2.499,00 por R$ 1.899,00 no Pix
🔗 https://bit.ly/tv-ml`;
  const drafts = parseTelegramMessages(message);
  assert.equal(drafts.length, 2);
  assert.deepEqual(drafts.map((item) => item.rede), ["mercadolivre", "mercadolivre"]);
  assert.equal(drafts[0].titulo, "Fone Bluetooth");
  assert.equal(drafts[0].preco_original, 199.9);
  assert.equal(drafts[0].preco_atual, 99.9);
  assert.equal(drafts[0].url_original, "https://mercadolivre.com/sec/fone");
  assert.equal(drafts[1].preco_atual, 1899);
});

test("Mercado Livre extrai cupom percentual, categoria, regras e validade DD.MM", () => {
  const message = `Afiliados e Criadores Mercado Livre Brasil
🎟️ MODA20 👉 20% OFF
Moda
Compra mín.: R$ 99 | Desconto máx: R$ 50
Válidos somente em 18.12
https://mercadolivre.com/sec/cupom`;
  const [draft] = parseTelegramMessages(message, { now: new Date("2026-12-14T10:00:00-03:00") });
  assert.equal(draft.rede, "mercadolivre");
  assert.equal(draft.tipo, "cupom");
  assert.equal(draft.cupom, "MODA20");
  assert.equal(draft.categoria, "Moda");
  assert.match(draft.descricao, /20% OFF/);
  assert.match(draft.descricao, /Compra mín/);
  assert.match(draft.descricao, /Desconto máx/);
  assert.equal(draft.validade_ate, "2026-12-18");
});

test("Mercado Livre aceita cupom em reais e nota de rodapé de validade", () => {
  const message = `Afiliados e Criadores Mercado Livre Brasil
🎟️ FRETE50 👉 R$ 50 OFF
Válido até 20.12
*Válidos até 20.12`;
  const [draft] = parseTelegramMessages(message, { now: new Date("2026-12-14T10:00:00-03:00") });
  assert.equal(draft.cupom, "FRETE50");
  assert.equal(draft.validade_ate, "2026-12-20");
});

test("Mercado Livre ignora enquetes e avisos internos de ganhos extras", () => {
  const poll = parseTelegramMessages("[ Enquete : qual categoria você prefere? ]");
  const internal = parseTelegramMessages("Ganhos Extras em MODA — comissão adicional para afiliados");
  assert.equal(poll.length, 0);
  assert.equal(internal.length, 0);
});

test("Mercado Livre reconhece validade somente hoje e validade singular DD.MM", () => {
  const hoje = `Afiliados e Criadores Mercado Livre Brasil
🎟️ HOJE10 👉 10% OFF
Válidos somente hoje`;
  const ate = `Afiliados e Criadores Mercado Livre Brasil
🎟️ CUPOM10 👉 R$ 10 OFF
Válido até 19.12`;
  const [draftHoje] = parseTelegramMessages(hoje, { now: new Date("2026-12-14T10:00:00-03:00") });
  const [draftAte] = parseTelegramMessages(ate, { now: new Date("2026-12-14T10:00:00-03:00") });
  assert.equal(draftHoje.validade_ate, "2026-12-14");
  assert.equal(draftAte.validade_ate, "2026-12-19");
});
test("reconhece Amazon como rede padrão de um canal público", () => {
  const message = `[Amazon]
Fone Bluetooth
Loja: Amazon
De R$ 199,90
Por R$ 129,90
https://amzn.to/fone-canal`;
  const [draft] = parseTelegramMessages(message);
  assert.equal(draft.rede, "amazon");
  assert.equal(draft.titulo, "Fone Bluetooth");
  assert.equal(draft.preco_atual, 129.9);
  assert.equal(draft.url_afiliado, "https://amzn.to/fone-canal");
});

test("Magalu com marcador 🏷Cupom não é classificado como Awin", () => {
  const message = `[Magalu]
Smart TV 4K
Por apenas R$ 1.899,00
🏷Cupom: TV10
https://www.magazinevoce.com.br/tv`;
  const [draft] = parseTelegramMessages(message);
  assert.equal(draft.rede, "magalu");
  assert.equal(draft.cupom, "TV10");
  assert.equal(draft.preco_atual, 1899);
});

test("usa affiliate_id Magalu para gerar URL de produto e ignora parcela no preço original", () => {
  const message = `[Magalu]
Smart TV 4K
De R$ 2.499,00
ou 10x de R$ 249,90
Por apenas R$ 1.999,00
🏷Cupom: TV10
Código: tv123
https://loja.example/produto-tv`;
  const [draft] = parseTelegramMessages(message, { affiliate_id: "magazineadbertolani" });
  assert.equal(draft.rede, "magalu");
  assert.equal(draft.codigo_externo, "tv123");
  assert.equal(draft.cupom, "TV10");
  assert.equal(draft.preco_original, 2499);
  assert.equal(draft.preco_atual, 1999);
  assert.equal(draft.url_original, "https://loja.example/produto-tv");
  assert.equal(draft.url_afiliado, "https://www.magazinevoce.com.br/magazineadbertolani/p/tv123/");
});

test("Magalu não publica produto individual quando o affiliate_id gera apenas a home da loja", () => {
  const drafts = parseTelegramMessages("[Magalu]\nProduto\nPor R$ 99,90\nhttps://www.magazinevoce.com.br/parceiro", {
    affiliate_id: "https://www.magazinevoce.com.br/magazineadbertolani/"
  });
  assert.equal(drafts.length, 0);
});

test("agrupa postagem oficial Magalu com linhas em branco, extrai cupom e ignora parcela", () => {
  const message = `[Magalu]
[14/12/2026 10:30] [Oficial] Influenciador Magalu:

Smart TV 4K Samsung
[ Foto ]

De R$ 2.499,00
Por apenas R$ 1.999,00
ou 10x de R$ 199,90
🏷Cupom: TV10
Código: tv123

👇 Clique no botão abaixo para comprar
🚚 Consulte as condições de entrega
🔍 Consulte seu CEP para verificar disponibilidade`;
  const [draft] = parseTelegramMessages(message, {
    magaluAffiliateId: "https://www.magazinevoce.com.br/magazineadbertolani/"
  });
  assert.equal(draft.rede, "magalu");
  assert.equal(draft.titulo, "Smart TV 4K Samsung");
  assert.equal(draft.preco_original, 2499);
  assert.equal(draft.preco_atual, 1999);
  assert.equal(draft.cupom, "TV10");
  assert.equal(draft.codigo_externo, "tv123");
  assert.equal(draft.url_afiliado, "https://www.magazinevoce.com.br/magazineadbertolani/p/tv123/");
  assert.match(draft.descricao || "", /10x de R\$ 199,90/);
  assert.doesNotMatch(draft.descricao || "", /Clique no botão|Consulte as condições|Consulte seu CEP|Código:/i);
});

test("cria um único rascunho de cupom para TOP ITENS sem preço individual", () => {
  const message = `[Magalu]
[14/12/2026 11:00] [Oficial] Influenciador Magalu:

TOP ITENS:
Descontos especiais em eletrodomésticos e casa
🎟️ Use o cupom especial CASA20

👇 Clique no botão abaixo para conferir`;
  const drafts = parseTelegramMessages(message, { affiliate_id: "magazineadbertolani" });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].tipo, "cupom");
  assert.equal(drafts[0].cupom, "CASA20");
  assert.equal(drafts[0].preco_atual, null);
  assert.equal(drafts[0].url_afiliado, "https://www.magazinevoce.com.br/magazineadbertolani/");
});


test("Magalu cria vitrine TOP ITENS com códigos únicos, URL /busca/ e capa dedicada", () => {
  const message = `[Magalu]
TOP ITENS:
Eletroportáteis
abc1234567 def7654321 abc1234567
R$ 20 OFF
Cupom: CASA20
Cupom: MAGALU10`;
  const [draft] = parseTelegramMessages(message, { affiliate_id: "magazineadbertolani" });
  assert.equal(draft.tipo, "vitrine_magalu");
  assert.equal(draft.badge, "Vitrine Magalu");
  assert.equal(draft.titulo, "Seleção Eletroportáteis Magalu — R$ 20 OFF");
  assert.deepEqual(draft.codigos_produto, ["abc1234567", "def7654321"]);
  assert.equal(draft.url_afiliado, "https://www.magazinevoce.com.br/magazineadbertolani/busca/abc1234567+def7654321/");
  assert.equal(draft.imagem_url, "/assets/img/capa-magalu-vitrine.svg");
  assert.equal(draft.cupom, "CASA20");
  assert.deepEqual(draft.cupons_adicionais, ["MAGALU10"]);
  assert.match(draft.descricao, /MAGALU10/);
});

test("Magalu reconhece Mais vendidos com múltiplos códigos e desconto percentual", () => {
  const message = `[Magalu]
Mais vendidos:
Utilidades Domésticas
a1b2c3d4e5 f6g7h8i9j0
12% OFF
🎟️ Use o cupom especial CASA12`;
  const [draft] = parseTelegramMessages(message);
  assert.equal(draft.tipo, "vitrine_magalu");
  assert.equal(draft.titulo, "Seleção Utilidades Domésticas Magalu — 12% OFF");
  assert.equal(draft.url_afiliado, "https://www.magazinevoce.com.br/magazineadbertolani/busca/a1b2c3d4e5+f6g7h8i9j0/");
});

test("Magalu preserva produto individual com Código e preço próprio", () => {
  const message = `[Magalu]
Notebook Lenovo
Código: 1234567890
De R$ 3.999,00
Por apenas R$ 3.699,00
Cupom: NOTE300`;
  const [draft] = parseTelegramMessages(message);
  assert.equal(draft.tipo, "produto");
  assert.equal(draft.codigo_externo, "1234567890");
  assert.equal(draft.preco_atual, 3699);
});



test("Magalu oficial descarta A LU RECOMENDA com emoji e preserva o título do produto", () => {
  const message = [
    "[14/12/2026 08:12] [Oficial] Influenciador Magalu:",
    "A LU RECOMENDA 💙",
    "Kit Shampoo + Leave-in Amend Luxe Creations Blonde Care",
    "Por apenas R$ 89,90",
    "Código: amend12345"
  ].join("\n");
  const [draft] = parseTelegramMessages(message, { affiliate_id: "magazineadbertolani" });
  assert.equal(draft.titulo, "Kit Shampoo + Leave-in Amend Luxe Creations Blonde Care");
});

test("Magalu oficial descarta OLHA ESSA OFERTA com emoji e preserva o título do produto", () => {
  const message = [
    "[14/12/2026 08:12] [Oficial] Influenciador Magalu:",
    "OLHA ESSA OFERTA 🛍️",
    "Jogo de Canecas de Chopp e Cerveja de Vidro Transparente 300ml Haus Co",
    "Por apenas R$ 59,90",
    "Código: caneca12345"
  ].join("\n");
  const [draft] = parseTelegramMessages(message, { affiliate_id: "magazineadbertolani" });
  assert.equal(draft.titulo, "Jogo de Canecas de Chopp e Cerveja de Vidro Transparente 300ml Haus Co");
});

test("Telegram extrai background-image de tgme_widget_message_photo_wrap sem baixar a foto", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    const html = '<div class="tgme_widget_message_wrap">' +
      '<div class="tgme_widget_message" data-post="canal_teste/12345">' +
      '<a style="background-image:url(\'https://cdn.telesco.pe/file/foto_teste.jpg\')" class="tgme_widget_message_photo_wrap js-message_photo"></a>' +
      '<div class="tgme_widget_message_text">Produto com foto<br>Por R$ 99,90</div>' +
      '<time datetime="2026-12-14T12:00:00+00:00"></time></div></div>';
    return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
  };
  try {
    const posts = await fetchChannelPosts("canal_teste");
    assert.equal(calls, 1);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].id, 12345);
    assert.equal(posts[0].imageUrl, "https://cdn.telesco.pe/file/foto_teste.jpg");
    assert.match(posts[0].text, /Produto com foto/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Magalu oficial ignora ACHADO DO DIA e extrai o nome real do kit de pneus", () => {
  const message = [
    "[14/12/2026 08:55] [Oficial] Influenciador Magalu:",
    "[ Foto ]", "",
    "ACHADO DO DIA NO MAGALU 🤩💙", "",
    "Kit 4 Pneu Xbri Aro 16 285/75r16 TL 10PR 126/123R Brutus T/A", "",
    "Por apenas R$ 2.499,90", "",
    "Código: pneu1234567", "",
    "👇 Clique no botão abaixo para comprar"
  ].join("\n");
  const [draft] = parseTelegramMessages(message, { affiliate_id: "magazineadbertolani" });
  assert.equal(draft.titulo, "Kit 4 Pneu Xbri Aro 16 285/75r16 TL 10PR 126/123R Brutus T/A");
  assert.equal(draft.codigo_externo, "pneu1234567");
  assert.equal(draft.preco_atual, 2499.9);
});

test("Magalu oficial Redken ignora chamada, parcelamento e rodapé e mantém um único produto", () => {
  const message = [
    "[14/12/2026 09:30] [Oficial] Influenciador Magalu:",
    "[ Foto ]", "",
    "ESSE PREÇO TÁ DEMAIS 💙🛍️", "",
    "Redken All Soft Heavy Cream - Máscara Capilar 500ml", "",
    "Por apenas R$ 204,16",
    "Ou em 3x de R$ 71,63", "",
    "Código: fgdc1f4a4g", "",
    "👇 Clique no botão abaixo para receber o kit desta postagem com o SEU LINK pronto no chat!"
  ].join("\n");
  const drafts = parseTelegramMessages(message, { affiliate_id: "magazineadbertolani" });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].titulo, "Redken All Soft Heavy Cream - Máscara Capilar 500ml");
  assert.equal(drafts[0].codigo_externo, "fgdc1f4a4g");
  assert.equal(drafts[0].preco_atual, 204.16);
  assert.doesNotMatch(drafts[0].titulo, /ESSE PREÇO|Por apenas|3x de/);
});

test("descrição individual Magalu é comercial e remove instruções de parceiros", () => {
  const message = [
    "[Magalu]",
    "Multiestilizador Dyson Airwrap Kit Completo",
    "Por apenas R$ 3.585,11",
    "ou 10x de R$ 407,40 sem juros",
    "🏷Cupom: CUPOMDYSON",
    "Código: ck945133a6",
    "👇 Clique no botão abaixo para receber o kit desta postagem com o SEU LINK pronto no chat!",
    "Pegar Meu Link",
    "Gere seu link para divulgar"
  ].join("\n");
  const [draft] = parseTelegramMessages(message);
  assert.match(draft.descricao, /10x de R\$ 407,40 sem juros/);
  assert.match(draft.descricao, /Cupom: CUPOMDYSON/);
  assert.match(draft.descricao, /Oferta verificada na loja oficial Magazine Luiza/);
  assert.doesNotMatch(draft.descricao, /receber o kit desta postagem|SEU LINK pronto no chat|Pegar Meu Link|Gere seu link|Código:|👇/i);
});

test("descrição de vitrine Magalu remove instruções e códigos internos de parceiros", () => {
  const message = [
    "[Magalu]",
    "TOP ITENS:",
    "Eletroportáteis",
    "abc1234567 def7654321",
    "Cupom: CASA20",
    "Código: interno-123",
    "👇 Clique no botão abaixo para receber o kit desta postagem com o SEU LINK pronto no chat!",
    "Pegar Meu Link",
    "Gere seu link"
  ].join("\n");
  const [draft] = parseTelegramMessages(message);
  assert.equal(draft.tipo, "vitrine_magalu");
  assert.match(draft.descricao, /Seleção especial de ofertas na loja oficial Magazine Luiza/);
  assert.match(draft.descricao, /CASA20/);
  assert.match(draft.descricao, /Confira os produtos participantes diretamente na vitrine/);
  assert.doesNotMatch(draft.descricao, /receber o kit desta postagem|SEU LINK pronto no chat|Pegar Meu Link|Gere seu link|Código:|👇|abc1234567/i);
});

test("Magalu oficial Dyson preserva o nome real, o preço e a parcela em uma única oferta", () => {
  const message = [
    "[14/12/2026 09:02] [Oficial] Influenciador Magalu:",
    "[ Foto ]", "",
    "OFERTA NATALINA DO INFLU ❤️🔗🎄", "",
    "Multiestilizador de cabelo Dyson Airwrap 127V Kit Completo", "",
    "🏷Cupom: CUPOMDYSON", "",
    "A partir de R$ 3.585,11 no pix",
    "ou 10x de R$ 407,40 sem juros", "",
    "Código: ck945133a6", "",
    "🚛 Consulte as condições de frete para sua região",
    "🔍 Consulte seu CEP para saber a disponibilidade"
  ].join("\n");
  const drafts = parseTelegramMessages(message, { affiliate_id: "magazineadbertolani" });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].titulo, "Multiestilizador de cabelo Dyson Airwrap 127V Kit Completo");
  assert.equal(drafts[0].codigo_externo, "ck945133a6");
  assert.equal(drafts[0].cupom, "CUPOMDYSON");
  assert.equal(drafts[0].preco_atual, 3585.11);
  assert.doesNotMatch(drafts[0].titulo, /OFERTA NATALINA|10x de|A partir de/);
});

test("Magalu vitrine remove chamada e extrai Utilidades Domésticas do texto do cupom UD12", () => {
  const message = [
    "[14/12/2026 08:04] [Oficial] Influenciador Magalu:",
    "[ Foto ]", "",
    "O DESCONTOU AUMENTOU!!! 🔗💙🎉", "",
    "GANHE 12% OFF EM TODA A CATEGORIA DE UTILIDADES DOMÉSTICAS 🍳🥛", "",
    "🏷Cupom: UD12",
    "TOP ITENS: 237663000 240749600 241884600 237084500 234782800 144136800"
  ].join("\n");
  const [draft] = parseTelegramMessages(message, { affiliate_id: "magazineadbertolani" });
  assert.equal(draft.tipo, "vitrine_magalu");
  assert.equal(draft.titulo, "Seleção Utilidades Domésticas Magalu — 12% OFF");
  assert.equal(draft.cupom, "UD12");
  assert.doesNotMatch(draft.titulo, /O DESCONTOU|GANHE/);
});

test("Magalu vitrine aceita TOP ITENS colado aos códigos e limpa categoria Eletroportáteis", () => {
  const message = [
    "[14/12/2026 08:33] [Oficial] Influenciador Magalu:",
    "[ Foto ]", "",
    "GANHE R$ 20 OFF em uma seleção de itens de ELETROPORTÁTEIS 🔗💙✨", "",
    "🏷Cupom: CUPOMEP20",
    "TOP ITENS:240373600 240428600 240428700 240570300 240570400 240894700"
  ].join("\n");
  const [draft] = parseTelegramMessages(message, { affiliate_id: "magazineadbertolani" });
  assert.equal(draft.tipo, "vitrine_magalu");
  assert.equal(draft.titulo, "Seleção Eletroportáteis Magalu — R$ 20 OFF");
  assert.equal(draft.cupom, "CUPOMEP20");
  assert.equal(draft.codigos_produto.length, 6);
});

test("Magalu individual com Código único não é dividido por parágrafos", () => {
  const message = [
    "[Magalu]",
    "[14/12/2026 09:30] [Oficial] Influenciador Magalu:", "",
    "ESSE PREÇO TÁ DEMAIS", "",
    "Redken All Soft Heavy Cream - Máscara Capilar 500ml", "",
    "Por apenas R$ 204,16", "",
    "Ou em 3x de R$ 71,63", "",
    "Código: fgdc1f4a4g"
  ].join("\n");
  const drafts = parseTelegramMessages(message);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].titulo, "Redken All Soft Heavy Cream - Máscara Capilar 500ml");
});

test("duplicidade por hash_dedup renova o rascunho existente sem inserir outro", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    const method = init.method || "GET";
    calls.push({ path: url.pathname, method, params: url.searchParams, body: init.body });
    if (url.pathname.endsWith("/ofertas_fila") && method === "GET") {
      throw new Error("A consulta de identidade deveria vir do cache em memória");
    }
    if (url.pathname.endsWith("/ofertas_curadas") || url.pathname.endsWith("/ofertas")) return Response.json([]);
    if (url.pathname.endsWith("/ofertas_fila") && method === "PATCH") return new Response(null, { status: 204 });
    throw new Error("Requisição inesperada: " + method + " " + url.pathname);
  };
  try {
    const result = await saveOfferDrafts([{
      rede: "magalu", codigo_externo: "codigo-1", titulo: "Produto de teste",
      preco_atual: 99.9, imagem_url: "https://cdn.example.com/produto.jpg",
      url_afiliado: "https://www.magazinevoce.com.br/parceiro/p/codigo-1/",
      hash_dedup: "hash-base"
    }], {
      auth: { baseUrl: "https://supabase.example", serviceKey: "service-role" },
      recentIdentities: {
        byHash: new Map(),
        byOrigin: new Map([["magalu:prod:codigo-1", { id: "fila-1", status: "pendente", origem_chave: "magalu:prod:codigo-1", hash_dedup: "hash-base" }]])
      }
    });
    assert.equal(result.length, 1);
    const patch = calls.find((call) => call.method === "PATCH");
    assert.ok(patch);
    assert.equal(JSON.parse(patch.body).origem_chave, "magalu:prod:codigo-1");
    assert.ok(Date.parse(JSON.parse(patch.body).expira_em) > Date.now());
    assert.equal(calls.filter((call) => call.method === "POST").length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("conflito 409/23505 no INSERT é recuperado como duplicidade", async () => {
  const originalFetch = globalThis.fetch;
  let queueLookups = 0;
  let inserted = 0;
  let patched = 0;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    const method = init.method || "GET";
    if (url.pathname.endsWith("/ofertas_fila") && method === "GET") {
      queueLookups++;
      return Response.json([{
        id: "fila-race", status: "pendente", origem_chave: "magalu:prod:codigo-2", hash_dedup: "hash-race"
      }]);
    }
    if (url.pathname.endsWith("/ofertas_curadas") || url.pathname.endsWith("/ofertas")) return Response.json([]);
    if (url.pathname.endsWith("/ofertas_fila") && method === "POST") {
      inserted++;
      return Response.json({ code: "23505", message: "duplicate key value violates unique constraint" }, { status: 409 });
    }
    if (url.pathname.endsWith("/ofertas_fila") && method === "PATCH") {
      patched++;
      return new Response(null, { status: 204 });
    }
    throw new Error("Requisição inesperada: " + method + " " + url.pathname);
  };
  try {
    const result = await saveOfferDrafts([{
      rede: "magalu", codigo_externo: "codigo-2", titulo: "Produto em corrida",
      preco_atual: 79.9, imagem_url: "https://cdn.example.com/produto-2.jpg",
      url_afiliado: "https://www.magazinevoce.com.br/parceiro/p/codigo-2/",
      hash_dedup: "hash-race"
    }], { auth: { baseUrl: "https://supabase.example", serviceKey: "service-role" } });
    assert.equal(result.length, 1);
    assert.equal(inserted, 1);
    assert.equal(queueLookups, 1);
    assert.equal(patched, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("PostgREST usa exclusivamente service_role e seleciona o schema afiliados", () => {
  const headers = restHeaders({
    serviceKey: "service-role-secret",
    apiKey: "anon-key",
    authorization: "Bearer user-session-token"
  }, "afiliados");
  assert.equal(headers.apikey, "service-role-secret");
  assert.equal(headers.Authorization, "Bearer service-role-secret");
  assert.equal(headers["Accept-Profile"], "afiliados");
  assert.equal(headers["Content-Profile"], "afiliados");
});

test("PostgREST bloqueia operações quando a service_role não está configurada", () => {
  assert.throws(
    () => restHeaders({ apiKey: "anon-key", authorization: "Bearer user-session-token" }, "afiliados"),
    /SUPABASE_SERVICE_ROLE_KEY/
  );
});


test("oferta individual Magalu preserva foto/banner Telegram como fallback quando não há foto de produto", async () => {
  const originalFetch = globalThis.fetch;
  let inserted = null;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === "www.magazinevoce.com.br") return new Response("indisponível", { status: 503 });
    assert.ok(url.pathname.endsWith("/ofertas_fila"));
    assert.equal(init.method, "POST");
    inserted = JSON.parse(init.body);
    return new Response(null, { status: 201 });
  };
  try {
    const result = await saveOfferDrafts([{
      tipo: "produto",
      rede: "magalu",
      anunciante: "Magazine Luiza",
      codigo_externo: "ck945133a6",
      titulo: "Multiestilizador de cabelo Dyson Airwrap 127V Kit Completo",
      cupom: "CUPOMDYSON",
      preco_atual: 3585.11,
      imagem_url: "https://cdn.telesco.pe/file/dyson-original.jpg",
      imagem_origem: "telegram_post",
      enquadramento_imagem: "contain",
      url_original: "https://www.magazinevoce.com.br/produto",
      url_afiliado: "https://www.magazinevoce.com.br/parceiro/p/ck945133a6/"
    }], {
      auth: { baseUrl: "https://supabase.example", serviceKey: "service-role" },
      networks: [{ rede: "magalu", affiliate_id: "magazineadbertolani" }],
      sourceLabel: "Telegram @canal_teste/123"
    });
    assert.equal(result.length, 1);
    assert.equal(inserted.origem, "telegram_parser");
    assert.equal(inserted.rede, "magalu");
    assert.equal(inserted.anunciante, "Magazine Luiza");
    assert.equal(inserted.titulo, "Multiestilizador de cabelo Dyson Airwrap 127V Kit Completo");
    assert.equal(inserted.imagem_url, "https://cdn.telesco.pe/file/dyson-original.jpg");
    assert.equal(inserted.imagem_origem, "telegram_post");
    assert.equal(inserted.enquadramento_imagem, "contain");
    assert.equal(inserted.status, "pendente");
    assert.equal(inserted.preco_atual, 3585.11);
    assert.equal(inserted.cupom, "CUPOMDYSON");
    assert.match(inserted.texto_bruto, /Telegram @canal_teste\/123/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("foto real a-static.mlcdn.com.br tem prioridade sobre telegram_post no Magalu", async () => {
  const originalFetch = globalThis.fetch;
  let inserted = null;
  const productPhoto = "https://a-static.mlcdn.com.br/470x352/produto/loja/123/foto.jpeg";
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === "www.magazinevoce.com.br") {
      return new Response('<meta property="og:image" content="' + productPhoto + '">', {
        status: 200, headers: { "Content-Type": "text/html" }
      });
    }
    assert.ok(url.pathname.endsWith("/ofertas_fila"));
    inserted = JSON.parse(init.body);
    return new Response(null, { status: 201 });
  };
  try {
    await saveOfferDrafts([{
      tipo: "produto", rede: "magalu", anunciante: "Magazine Luiza",
      codigo_externo: "ck945133a6", titulo: "Fone Bluetooth JBL",
      imagem_url: "https://cdn1.telesco.pe/file/post.jpg", imagem_origem: "telegram_post",
      url_original: "https://www.magazinevoce.com.br/produto",
      url_afiliado: "https://www.magazinevoce.com.br/parceiro/p/ck945133a6/"
    }], { auth: { baseUrl: "https://supabase.example", serviceKey: "service-role" } });
    assert.equal(inserted.imagem_url, productPhoto);
    assert.equal(inserted.imagem_origem, "pagina_oferta");
  } finally { globalThis.fetch = originalFetch; }
});


test("logo_influ_magalu não bloqueia telegram_post como fallback de produto específico", async () => {
  const originalFetch = globalThis.fetch;
  let inserted = null;
  const telegramPhoto = "https://cdn1.telesco.pe/file/post-magalu.jpg";
  const influencerLogo = "https://a-static.mlcdn.com.br/logo_influ_magalu.png";
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === "www.magazinevoce.com.br") {
      return new Response('<meta property="og:image" content="' + influencerLogo + '">', {
        status: 200, headers: { "Content-Type": "text/html" }
      });
    }
    assert.ok(url.pathname.endsWith("/ofertas_fila"));
    inserted = JSON.parse(init.body);
    return new Response(null, { status: 201 });
  };
  try {
    await saveOfferDrafts([{
      tipo: "produto", rede: "magalu", anunciante: "Magazine Luiza",
      codigo_externo: "ck945133a6", titulo: "Produto Magalu",
      imagem_url: telegramPhoto, imagem_origem: "telegram_post",
      url_original: "https://www.magazinevoce.com.br/produto",
      url_afiliado: "https://www.magazinevoce.com.br/parceiro/p/ck945133a6/"
    }], { auth: { baseUrl: "https://supabase.example", serviceKey: "service-role" } });
    assert.equal(inserted.imagem_url, telegramPhoto);
    assert.equal(inserted.imagem_origem, "telegram_post");
  } finally { globalThis.fetch = originalFetch; }
});

test("links gerais da loja Magalu continuam aceitando logo_influ_magalu", async () => {
  const originalFetch = globalThis.fetch;
  let inserted = null;
  const logo = "https://a-static.mlcdn.com.br/logo_influ_magalu.png";
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === "www.magazinevoce.com.br") {
      return new Response('<meta property="og:image" content="' + logo + '">', {
        status: 200, headers: { "Content-Type": "text/html" }
      });
    }
    assert.ok(url.pathname.endsWith("/ofertas_fila"));
    inserted = JSON.parse(init.body);
    return new Response(null, { status: 201 });
  };
  try {
    await saveOfferDrafts([{
      tipo: "cupom", rede: "magalu", anunciante: "Magazine Luiza",
      titulo: "Cupom Magalu - TOP ITENS", cupom: "TESTE10",
      url_original: "https://www.magazinevoce.com.br/parceiro/busca/",
      url_afiliado: "https://www.magazinevoce.com.br/parceiro/busca/"
    }], {
      auth: { baseUrl: "https://supabase.example", serviceKey: "service-role" },
      networks: [{ rede: "magalu", logo_url: logo }]
    });
    assert.equal(inserted.imagem_url, logo);
    assert.equal(inserted.imagem_origem, "logo_anunciante");
  } finally { globalThis.fetch = originalFetch; }
});

test("saveOfferDrafts normaliza descrições individuais e vitrines antes de gravar a fila", async () => {
  const originalFetch = globalThis.fetch;
  const inserted = [];
  globalThis.fetch = async (input, init = {}) => {
    if (String(input).endsWith("/ofertas_fila")) {
      inserted.push(JSON.parse(init.body));
      return new Response(null, { status: 201 });
    }
    throw new Error("Requisição inesperada: " + String(input));
  };
  try {
    await saveOfferDrafts([
      {
        rede: "magalu", tipo: "produto", anunciante: "Parceiro Magalu",
        titulo: "Produto individual", codigo_externo: "item123",
        texto_bruto: "Produto individual\nou 1x de R$ 65,99\nCupom: CASA10\nCódigo: item123\n👇 receber o kit desta postagem com o SEU LINK pronto no chat!",
        descricao: "👇 Clique no botão abaixo para receber o kit desta postagem com o SEU LINK pronto no chat!",
        cupom: "CASA10", preco_atual: 65.99, imagem_url: "https://cdn.example.com/individual.jpg", url_afiliado: "https://www.magazinevoce.com.br/parceiro/p/item123/"
      },
      {
        rede: "magalu", tipo: "vitrine_magalu", badge: "Vitrine Magalu",
        anunciante: "Parceiro Magalu", titulo: "Seleção Casa",
        codigos_produto: ["abc1234567", "def7654321"], cupom: "CASA20",
        imagem_url: "https://cdn.example.com/vitrine.jpg",
        texto_bruto: "TOP ITENS:\nabc1234567 def7654321\n👇 Pegar Meu Link\nGere seu link",
        descricao: "Pegar Meu Link — Gere seu link",
        url_afiliado: "https://www.magazinevoce.com.br/parceiro/busca/abc1234567+def7654321/"
      }
    ], { auth: { baseUrl: "https://supabase.example", serviceKey: "service-role" } });
    assert.equal(inserted.length, 2);
    assert.match(inserted[0].descricao, /1x de R\$ 65,99/);
    assert.match(inserted[0].descricao, /Cupom: CASA10/);
    assert.doesNotMatch(inserted[0].descricao, /receber o kit|SEU LINK|Pegar Meu Link|Gere seu link|Código:|👇/i);
    assert.match(inserted[1].descricao, /Seleção especial de ofertas na loja oficial Magazine Luiza/);
    assert.doesNotMatch(inserted[1].descricao, /Pegar Meu Link|Gere seu link|Código:|👇|abc1234567/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("syncPublishedOffer sem origem_chave faz INSERT sem ON CONFLICT e atualiza por identidade em caso de duplicidade", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    const method = init.method || "GET";
    calls.push({ url, method, body: init.body });
    if (method === "POST") return Response.json({ code: "23505", message: "duplicate key" }, { status: 409 });
    if (method === "GET") return Response.json([{ id: "public-row-1" }]);
    if (method === "PATCH") return new Response(null, { status: 204 });
    throw new Error("Requisição inesperada: " + method);
  };
  try {
    await syncPublishedOffer({ baseUrl: "https://supabase.example", serviceKey: "service-role" }, {
      rede: "magalu", anunciante: "Magazine Luiza", codigo_externo: "item123",
      titulo: "Produto atualizado", preco_atual: 65.99,
      url_afiliado: "https://www.magazinevoce.com.br/parceiro/p/item123/",
      origem_chave: null, expira_em: "2026-12-16T00:00:00Z"
    });
    const insert = calls.find((call) => call.method === "POST");
    assert.ok(insert);
    assert.equal(insert.url.searchParams.has("on_conflict"), false);
    const lookup = calls.find((call) => call.method === "GET");
    assert.equal(lookup.url.searchParams.get("rede"), "eq.magalu");
    assert.equal(lookup.url.searchParams.get("produto_id_externo"), "eq.item123");
    const update = calls.find((call) => call.method === "PATCH");
    assert.ok(update);
    assert.equal(JSON.parse(update.body).titulo, "Produto atualizado");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("syncPublishedOffer usa ON CONFLICT somente com origem_chave preenchida", async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl;
  globalThis.fetch = async (input) => {
    requestUrl = new URL(input);
    return new Response(null, { status: 201 });
  };
  try {
    await syncPublishedOffer({ baseUrl: "https://supabase.example", serviceKey: "service-role" }, {
      rede: "magalu", anunciante: "Magazine Luiza", codigo_externo: "item456",
      titulo: "Produto com origem", preco_atual: 45,
      url_afiliado: "https://www.magazinevoce.com.br/parceiro/p/item456/",
      origem_chave: "magalu:prod:item456"
    });
    assert.equal(requestUrl.searchParams.get("on_conflict"), "origem_chave");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("limpeza da fila chama RPC transacional para zerar cursor dos canais ativos", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (input, init = {}) => {
    request = { url: String(input), init };
    return Response.json({ rascunhos_removidos: 4, canais_reiniciados: 2 });
  };
  try {
    const result = await clearPendingTelegramQueue({
      baseUrl: "https://supabase.example",
      serviceKey: "service-role"
    });
    assert.match(request.url, /\/rest\/v1\/rpc\/limpar_fila_telegram_pendentes$/);
    assert.equal(request.init.method, "POST");
    assert.deepEqual(JSON.parse(request.init.body), {});
    assert.equal(result.rascunhos_removidos, 4);
    assert.equal(result.canais_reiniciados, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("Telegram extrai foto do HTML real com classes múltiplas e style após href", async () => {
  const originalFetch = globalThis.fetch;
  const photoUrl = "https://cdn4.telesco.pe/file/R_LOQXuP9_...jpg";
  globalThis.fetch = async (input) => {
    assert.match(String(input), /^https:\/\/t\.me\/s\/parceiromagaludivulgador/);
    return new Response(`<!doctype html><div class="tgme_widget_message_wrap js-widget_message_wrap">
      <div class="tgme_widget_message" data-post="parceiromagaludivulgador/79760">
        <div class="tgme_widget_message_text">Multiestilizador de cabelo Dyson Airwrap 127V Kit Completo<br>Por R$ 3.585,11<br>Código: ck945133a6</div>
        <a class="tgme_widget_message_photo_wrap 5905638229266861568 1375013550_460000768"
           href="https://t.me/parceiromagaludivulgador/79760"
           style="width:800px;background-image:url('${photoUrl}')"></a>
      </div></div>`, { headers: { "Content-Type": "text/html" } });
  };
  try {
    const [post] = await fetchChannelPosts("parceiromagaludivulgador");
    assert.equal(post.id, 79760);
    assert.equal(post.imageUrl, photoUrl);
    const [draft] = parseTelegramMessages("[Magalu]\n" + post.text, { affiliate_id: "magazineadbertolani" });
    assert.equal(draft.titulo, "Multiestilizador de cabelo Dyson Airwrap 127V Kit Completo");
    draft.imagem_url = post.imageUrl;
    draft.imagem_origem = "telegram_post";
    let payload;
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(input);
      if (url.hostname === "www.magazinevoce.com.br") return new Response("indisponível", { status: 503 });
      assert.ok(url.pathname.endsWith("/rest/v1/ofertas_fila"));
      payload = JSON.parse(init.body);
      return new Response(null, { status: 201 });
    };
    await saveOfferDrafts([draft], { auth: { baseUrl: "https://supabase.example", serviceKey: "service-role" } });
    assert.equal(payload.imagem_url, photoUrl);
    assert.equal(payload.imagem_origem, "telegram_post");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("vitrine Magalu rejeita foto temporária Telegram mesmo com classe blured", async () => {
  const originalFetch = globalThis.fetch;
  const photoUrl = "https://cdn1.telesco.pe/file/vitrine-magalu-campanha.jpg";
  let payload;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.startsWith("https://t.me/s/")) {
      return new Response(`<div class="tgme_widget_message_wrap">
        <div class="tgme_widget_message" data-post="canal_teste/79761">
          <div class="tgme_widget_message_text">TOP ITENS: abc1234567 def7654321</div>
          <a class="tgme_widget_message_photo_wrap blured extra-class" href="https://t.me/canal_teste/79761"
             style="width:800px;background-image:url('${photoUrl}')"></a>
        </div></div>`, { headers: { "Content-Type": "text/html" } });
    }
    if (url.startsWith("https://www.magazinevoce.com.br/")) {
      return new Response("<html><head><title>Vitrine</title></head></html>", { headers: { "Content-Type": "text/html" } });
    }
    payload = JSON.parse(init.body);
    return new Response(null, { status: 201 });
  };
  try {
    const [post] = await fetchChannelPosts("canal_teste");
    assert.equal(post.imageUrl, photoUrl);
    const [draft] = parseTelegramMessages("[Magalu]\n" + post.text, { affiliate_id: "magazineadbertolani", telegramImageUrl: post.imageUrl });
    assert.equal(draft.tipo, "vitrine_magalu");
    assert.equal(draft.imagem_url, "/assets/img/capa-magalu-vitrine.svg");
    assert.equal(draft.imagem_origem, "capa_vitrine");
    await saveOfferDrafts([draft], { auth: { baseUrl: "https://supabase.example", serviceKey: "service-role" } });
    assert.equal(payload.imagem_url, "/assets/img/capa-magalu-vitrine.svg");
    assert.equal(payload.imagem_origem, "capa_vitrine");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("vitrine Magalu sem foto no Telegram e sem og:image usa capa SVG de fallback", async () => {
  const originalFetch = globalThis.fetch;
  let payload;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.startsWith("https://t.me/s/")) {
      return new Response(`<div class="tgme_widget_message_wrap">
        <div class="tgme_widget_message" data-post="canal_teste/79762">
          <div class="tgme_widget_message_text">TOP ITENS: abc1234567 def7654321</div>
        </div></div>`, { headers: { "Content-Type": "text/html" } });
    }
    if (url.startsWith("https://www.magazinevoce.com.br/")) {
      return new Response("<html><head><title>Vitrine</title></head></html>", { headers: { "Content-Type": "text/html" } });
    }
    payload = JSON.parse(init.body);
    return new Response(null, { status: 201 });
  };
  try {
    const [post] = await fetchChannelPosts("canal_teste");
    const [draft] = parseTelegramMessages("[Magalu]\n" + post.text, { affiliate_id: "magazineadbertolani", telegramImageUrl: post.imageUrl });
    assert.equal(draft.imagem_url, "/assets/img/capa-magalu-vitrine.svg");
    assert.equal(draft.imagem_origem, "capa_vitrine");
    await saveOfferDrafts([draft], { auth: { baseUrl: "https://supabase.example", serviceKey: "service-role" } });
    assert.equal(payload.imagem_url, "/assets/img/capa-magalu-vitrine.svg");
    assert.equal(payload.imagem_origem, "capa_vitrine");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchChannelPosts extrai fotos dos posts 79831–79834 com blured, classes extras e url em aspas simples", async () => {
  const originalFetch = globalThis.fetch;
  const ids = [79831, 79832, 79833, 79834];
  globalThis.fetch = async (input) => {
    assert.match(String(input), /^https:\/\/t\.me\/s\/parceiromagaludivulgador/);
    const posts = ids.map(id => {
      const image = "https://cdn1.telesco.pe/file/post-" + id + ".jpg";
      return "<div class=\"tgme_widget_message_wrap\"><div class=\"tgme_widget_message\" data-post=\"parceiromagaludivulgador/" + id + "\"><div class=\"tgme_widget_message_text\">Produto " + id + "</div><a class=\"tgme_widget_message_photo_wrap blured 4981197100632706355 1159775327_460000563\" href=\"https://t.me/parceiromagaludivulgador/" + id + "\" style=\"width:446px;background-image:url('" + image + "')\"><div class=\"tgme_widget_message_photo\"></div></a></div></div>";
    }).join("");
    return new Response(posts, { status: 200, headers: { "Content-Type": "text/html" } });
  };
  try {
    const posts = await fetchChannelPosts("parceiromagaludivulgador");
    assert.deepEqual(posts.map(post => post.id), ids);
    for (const post of posts) assert.equal(post.imageUrl, "https://cdn1.telesco.pe/file/post-" + post.id + ".jpg");
    const direct = "<a class=\"tgme_widget_message_photo_wrap blured a b\" href=\"https://t.me/canal/1\" style=\"width:446px;background-image:url('https://cdn1.telesco.pe/file/direta.jpg')\"></a>";
    assert.equal(extractTelegramWidgetImageFromHtml(direct), "https://cdn1.telesco.pe/file/direta.jpg");
  } finally { globalThis.fetch = originalFetch; }
});
