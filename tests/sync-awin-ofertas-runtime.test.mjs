import test from "node:test";
import assert from "node:assert/strict";
import { validarOfertas } from "../scripts/sync-awin-ofertas.js";

test("validarOfertas executa limpeza HTML, extração de imagem e classificação sem ReferenceError", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(
    '<html><head><meta property="og:image" content="https://cdn.oster.com.br/foto.jpg?a=1&amp;b=2"></head></html>',
    { status: 200, headers: { "content-type": "text/html" } }
  );

  try {
    const resultado = await validarOfertas(
      [{
        setor: "Eletrodomésticos",
        anunciante: "Oster",
        descricao: "Fritadeira sem Óleo Air Fryer Oster 4L &amp; Painel Digital",
        link: "https://www.oster.com.br/ofertas/air-fryer",
        merchant_id: "123",
        valor_de: "499,90",
        valor_para: "299,90",
        marca: "Oster"
      }],
      [{ id: "123", name: "Oster", displayUrl: "https://www.oster.com.br" }],
      { anunciantes: [{ merchant_id: "123", nome: "Oster", ativo: true, aliases: [] }] },
      { now: new Date("2026-12-19T12:00:00.000Z") }
    );

    assert.equal(resultado.stats.aprovados, 1);
    assert.equal(resultado.ofertas.length, 1);
    const oferta = resultado.ofertas[0];
    assert.match(oferta.descricao, /& Painel Digital/);
    assert.equal(oferta.categoria, "Eletrodomésticos");
    assert.equal(oferta.grupo, "Air Fryer");
    assert.ok(oferta.tags.includes("air fryer"));
    assert.equal(oferta.imagem_url, "https://cdn.oster.com.br/foto.jpg?a=1&b=2");
    assert.equal(oferta.preco_atual, 299.9);
    assert.equal(oferta.preco_original, 499.9);
    assert.equal(oferta.desconto_percentual, 40);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
