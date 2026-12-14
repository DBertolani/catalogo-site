import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { parseTelegramMessages, gerarCodigoPublico } from "../admin/telegram-parser.mjs";
import { restHeaders } from "../functions/_utils/telegram.js";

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

test("aceita affiliate_id Magalu em URL completa e gera página raiz sem código", () => {
  const message = `[Magalu]
Ofertas da loja Magalu
Por apenas R$ 99,90`;
  const [draft] = parseTelegramMessages(message, {
    magaluAffiliateId: "https://www.magazinevoce.com.br/magazineadbertolani/"
  });
  assert.equal(draft.url_afiliado, "https://www.magazinevoce.com.br/magazineadbertolani/");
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
  assert.doesNotMatch(draft.descricao || "", /Clique no botão|Consulte as condições|Consulte seu CEP|10x de R\$/i);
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
