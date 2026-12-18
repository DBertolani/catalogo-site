import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { persistPublishedOffer, removePublishedOffer } from "../admin/published-offers.mjs";

function fakeClient(options = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      const state = { table, action: "", payload: null, where: null };
      const chain = {
        update(payload) { state.action = "update"; state.payload = payload; calls.push(state); return chain; },
        delete() { state.action = "delete"; calls.push(state); return chain; },
        eq(column, value) { state.where = { column, value }; return chain; },
        select() { return chain; },
        then(resolve, reject) {
          const isPublic = state.table === "ofertas";
          const error = isPublic ? options.publicError || null : null;
          const data = isPublic ? (options.publicRows === undefined ? [{ id: "publica-1" }] : options.publicRows) : [{ id: "curada-1" }];
          return Promise.resolve({ error, data }).then(resolve, reject);
        }
      };
      return chain;
    }
  };
}

test("editar oferta publicada atualiza curadoria e registro correspondente do catálogo", async () => {
  const client = fakeClient();
  await persistPublishedOffer(client, {
    curatedId: "curada-1",
    publicId: "publica-1",
    curatedPayload: { titulo: "Título revisado", descricao: "Descrição limpa", categoria: "Eletrônicos", ativo: false, expira_em: "2026-12-20T00:00:00.000Z" },
    publicPayload: { titulo: "Título revisado", preco_atual: 62.69, categoria: "Eletrônicos", ativo: false, expira_em: "2026-12-20T00:00:00.000Z", link_afiliado: "https://loja.example/novo-link" }
  });
  assert.deepEqual(client.calls.map(({ table, action }) => [table, action]), [
    ["ofertas_curadas", "update"], ["ofertas", "update"]
  ]);
  assert.equal(client.calls[0].where.value, "curada-1");
  assert.equal(client.calls[1].where.value, "publica-1");
  assert.equal(client.calls[0].payload.descricao, "Descrição limpa");
  for (const field of ["categoria", "ativo", "expira_em"]) assert.equal(client.calls[0].payload[field], client.calls[1].payload[field]);
  assert.equal(client.calls[1].payload.link_afiliado, "https://loja.example/novo-link");
});

test("editar oferta publicada sem par público atualiza apenas a curadoria", async () => {
  const client = fakeClient();
  await persistPublishedOffer(client, {
    curatedId: "curada-2",
    publicId: null,
    curatedPayload: { titulo: "Oferta manual" },
    publicPayload: null
  });
  assert.equal(client.calls.length, 1);
  assert.equal(client.calls[0].table, "ofertas_curadas");
  const result = await persistPublishedOffer(fakeClient(), { curatedId: "curada-2", publicId: null, curatedPayload: { titulo: "Oferta manual" }, publicPayload: null });
  assert.match(result.warnings.join(" "), /não possui registro espelhado/);
});

test("remover oferta publicada exclui o par público e a curadoria", async () => {
  const client = fakeClient();
  await removePublishedOffer(client, { curatedId: "curada-3", publicId: "publica-3" });
  assert.deepEqual(client.calls.map(({ table, action }) => [table, action]), [
    ["ofertas", "delete"], ["ofertas_curadas", "delete"]
  ]);
  assert.equal(client.calls[0].where.value, "publica-3");
  assert.equal(client.calls[1].where.value, "curada-3");
});

test("persistPublishedOffer avisa quando afiliados.ofertas não retorna linhas", async () => {
  const result = await persistPublishedOffer(fakeClient({ publicRows: [] }), {
    curatedId: "curada-1", publicId: "publica-inexistente", curatedPayload: { titulo: "Revisada" }, publicPayload: { titulo: "Revisada" }
  });
  assert.equal(result.espelhoAtualizado, false);
  assert.match(result.warnings.join(" "), /0 linhas atualizadas/);
});

test("persistPublishedOffer avisa quando a atualização do espelho falha", async () => {
  const result = await persistPublishedOffer(fakeClient({ publicError: { message: "permission denied" } }), {
    curatedId: "curada-1", publicId: "publica-1", curatedPayload: { titulo: "Revisada" }, publicPayload: { titulo: "Revisada" }
  });
  assert.equal(result.espelhoAtualizado, false);
  assert.match(result.warnings.join(" "), /permission denied/);
});

test("savePublishedOffer monta os campos espelhados de validade, categoria, ativo e link", async () => {
  const source = await readFile(new URL("../admin/admin.js", import.meta.url), "utf8");
  const start = source.indexOf("async function savePublishedOffer()");
  const end = source.indexOf("async function saveEditorDraft()", start);
  assert.ok(start >= 0 && end > start);
  const body = source.slice(start, end);
  for (const fragment of [
    "categoria: payload.categoria",
    "ativo: $(" + '"offerActive"' + ").checked",
    "expira_em: payload.expira_em",
    "link_afiliado: payload.url_afiliado",
    "url_destino: payload.url_afiliado"
  ]) assert.ok(body.includes(fragment), "Campo ausente no salvamento: " + fragment);
});
