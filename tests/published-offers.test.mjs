import test from "node:test";
import assert from "node:assert/strict";
import { persistPublishedOffer, removePublishedOffer } from "../admin/published-offers.mjs";

function fakeClient() {
  const calls = [];
  return {
    calls,
    from(table) {
      return {
        update(payload) {
          calls.push({ table, action: "update", payload });
          return this;
        },
        delete() {
          calls.push({ table, action: "delete" });
          return this;
        },
        eq(column, value) {
          calls[calls.length - 1].where = { column, value };
          return Promise.resolve({ error: null });
        }
      };
    }
  };
}

test("editar oferta publicada atualiza curadoria e registro correspondente do catálogo", async () => {
  const client = fakeClient();
  await persistPublishedOffer(client, {
    curatedId: "curada-1",
    publicId: "publica-1",
    curatedPayload: { titulo: "Título revisado", descricao: "Descrição limpa" },
    publicPayload: { titulo: "Título revisado", preco_atual: 62.69 }
  });
  assert.deepEqual(client.calls.map(({ table, action }) => [table, action]), [
    ["ofertas_curadas", "update"], ["ofertas", "update"]
  ]);
  assert.equal(client.calls[0].where.value, "curada-1");
  assert.equal(client.calls[1].where.value, "publica-1");
  assert.equal(client.calls[0].payload.descricao, "Descrição limpa");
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
