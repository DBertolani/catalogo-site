import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { parseTelegramMessages, gerarCodigoPublico } from "../admin/telegram-parser.mjs";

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
