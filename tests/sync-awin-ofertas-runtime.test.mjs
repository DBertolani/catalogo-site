import test from "node:test";
import assert from "node:assert/strict";
import { validarOfertas } from "../scripts/sync-awin-ofertas.js";

test("validarOfertas executa limpeza de texto, decode HTML e classificação compartilhada", async () => {
  const rows = [{
    setor: "Eletrodomésticos",
    anunciante: "Loja Teste",
    descricao: "Cafeteira Espresso Oster &amp; Perfect Brew de R$ 499,90 por R$ 299,90",
    marca: "Oster",
    de: "01/01/2026",
    ate: "31/12/2099",
    valor_de: "499,90",
    valor_para: "299,90",
    link: "https://lojateste.com.br/ofertas/cafeteira",
    merchant_id: "123"
  }];
  const programs = [{ id: 123, name: "Loja Teste", logoUrl: "" }];
  const config = { anunciantes: [{ merchant_id: "123", nome: "Loja Teste", ativo: true }] };

  const result = await validarOfertas(rows, programs, config, {
    now: new Date("2026-12-19T12:00:00-03:00"),
    buscarImagem: async () => ""
  });

  assert.equal(result.stats.aprovados, 1);
  assert.equal(result.ofertas.length, 1);
  assert.match(result.ofertas[0].descricao, /Oster & Perfect Brew/);
  assert.equal(result.ofertas[0].categoria, "Eletrodomésticos");
  assert.equal(result.ofertas[0].grupo, "Cafeteiras");
  assert.ok(Array.isArray(result.ofertas[0].tags));
  assert.ok(result.ofertas[0].tags.length > 0);
  assert.equal(result.ofertas[0].preco_atual, 299.9);
});
