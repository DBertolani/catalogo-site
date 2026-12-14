import test from "node:test";
import assert from "node:assert/strict";
import {
  prepararRascunhoParaPublicacao, publicarSelecionadosDaFila, excluirSelecionadosDaFila
} from "../admin/published-offers.mjs";

test("prepara rascunho para publicar preservando imagem, origem, descrição e validade", () => {
  const prepared = prepararRascunhoParaPublicacao({
    id: "fila-1", rede: "magalu", codigo_externo: "abc123",
    url_afiliado: "https://www.magazinevoce.com.br/p/abc123",
    detalhes: "1x de R$ 65,99. Cupom CASA10.",
    origem_chave: "magalu:prod:abc123", expira_em: "2026-12-16T00:00:00.000Z",
    imagem_origem: "telegram_post", enquadramento_imagem: "contain"
  }, Date.parse("2026-12-14T12:00:00.000Z"));
  assert.equal(prepared.descricao, "1x de R$ 65,99. Cupom CASA10.");
  assert.equal(prepared.origem_chave, "magalu:prod:abc123");
  assert.equal(prepared.imagem_origem, "telegram_post");
  assert.equal(prepared.expira_em, "2026-12-16T00:00:00.000Z");
});

test("rascunho sem validade recebe janela de 48 horas e origem estável", () => {
  const now = Date.parse("2026-12-14T12:00:00.000Z");
  const prepared = prepararRascunhoParaPublicacao({
    id: "fila-2", rede: "awin", codigo_externo: "sku-2",
    url_afiliado: "https://loja.example/p/sku-2", titulo: "Produto"
  }, now);
  assert.equal(prepared.expira_em, "2026-12-16T12:00:00.000Z");
  assert.equal(prepared.origem_chave, "awin:manual:sku-2");
});

test("publicação em lote processa todos os selecionados sequencialmente e registra falhas", async () => {
  const calls = [];
  const result = await publicarSelecionadosDaFila([
    { id: "1" }, { id: "2" }, { id: "3" }
  ], async (row) => {
    calls.push(row.id);
    if (row.id === "2") throw new Error("URL inválida");
    return "oferta-" + row.id;
  });
  assert.deepEqual(calls, ["1", "2", "3"]);
  assert.deepEqual(result.publicados.map((row) => row.id), ["1", "3"]);
  assert.deepEqual(result.falhas.map((row) => row.id), ["2"]);
  assert.equal(result.falhas[0].error, "URL inválida");
});

test("exclusão em lote remove apenas os IDs selecionados da fila", async () => {
  let query;
  const client = {
    from(table) {
      assert.equal(table, "ofertas_fila");
      return {
        delete() { return this; },
        in(column, values) { query = { column, values }; return Promise.resolve({ error: null }); }
      };
    }
  };
  const removed = await excluirSelecionadosDaFila(client, ["fila-1", "fila-2", "fila-1", ""]);
  assert.equal(removed, 2);
  assert.deepEqual(query, { column: "id", values: ["fila-1", "fila-2"] });
});
