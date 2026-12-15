import test from "node:test";
import assert from "node:assert/strict";
import { inferirMarca } from "../shared/brand-utils.mjs";

test("infere marca pelo título ou anunciante ignorando caixa e acentos", () => {
  assert.equal(inferirMarca("Smartphone XIAOMI Redmi Note"), "Xiaomi");
  assert.equal(inferirMarca("Camiseta", "Malwee: Outlet"), "Malwee");
  assert.equal(inferirMarca("Liquidificador", "Electrolúx Brasil"), "Electrolux");
  assert.equal(inferirMarca("Produto sem fabricante", "Loja Parceira"), "");
});
