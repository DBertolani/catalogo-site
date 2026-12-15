import test from "node:test";
import assert from "node:assert/strict";
import { inferirMarca } from "../shared/brand-utils.mjs";
import { postPermitidoPeloNicho } from "../functions/api/sync-telegram-channels.js";

test("infere marca pelo título ou anunciante ignorando caixa e acentos", () => {
  assert.equal(inferirMarca("Smartphone XIAOMI Redmi Note"), "Xiaomi");
  assert.equal(inferirMarca("Camiseta", "Malwee: Outlet"), "Malwee");
  assert.equal(inferirMarca("Liquidificador", "Electrolúx Brasil"), "Electrolux");
  assert.equal(inferirMarca("Produto sem fabricante", "Loja Parceira"), "");
});

test("filtro de nicho aceita termos permitidos e prioriza palavras bloqueadas", () => {
  const config = { ativo: true, palavras_permitidas: ["smart tv", "eletrodomestico"], palavras_bloqueadas: ["usado"] };
  assert.equal(postPermitidoPeloNicho("Smart TV 55 polegadas", config), true);
  assert.equal(postPermitidoPeloNicho("Eletrodoméstico novo", config), true);
  assert.equal(postPermitidoPeloNicho("Smart TV usado", config), false);
  assert.equal(postPermitidoPeloNicho("Cadeira gamer", config), false);
  assert.equal(postPermitidoPeloNicho("Cadeira gamer", { ...config, ativo: false }), true);
});
