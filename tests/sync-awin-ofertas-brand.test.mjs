import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { normalizarMarcaOferta, makeId, mapearCsv } from "../scripts/sync-awin-ofertas.js";

const sha1Protegidos = {
  "shared/product-url.mjs": "19c88b2357064b8762be46dfc9556fe5e7ab1f5c",
  "functions/api/reprocess-magalu-images.js": "40efb5977e09ffc855a8d055791a5cfaef72a3e5",
  "functions/_utils/affiliate-links.js": "f1ef74d117d44b07fa3882cade466a35dab9ba59",
  "functions/_utils/telegram.js": "2b09079b4e961ede68c9ded6ec9d789b5b0a8f29",
  "functions/p/[id].js": "6bffb4ea79f31bf65cb25487c7b1c37099cae59c",
  "functions/_utils/sheets.js": "3cef19f5f28e3c8c65c99e9876c2047630cab815"
};

test("infere Electrolux quando a marca não vem no feed", () => {
  assert.equal(normalizarMarcaOferta({
    marca: "", anunciante: "Webcontinental BR",
    titulo: "Ar Condicionado Electrolux Maxcomfort", descricao: "Ar Condicionado Electrolux Maxcomfort"
  }), "Electrolux");
});

test("mapeia o campo de marca quando fornecido no CSV do feed", () => {
  const rows = mapearCsv([
    ["Setor", "Anunciante", "Descrição", "Marca", "Link"],
    ["Informática", "Fastshop BR", "Notebook Lenovo Yoga Slim 7i", "Fastshop BR", "https://fastshop.com.br/oferta"]
  ]);
  assert.equal(rows[0].marca, "Fastshop BR");
});

test("infere Lenovo pelo título quando a marca está vazia", () => {
  assert.equal(normalizarMarcaOferta({
    marca: "", anunciante: "Fastshop BR",
    titulo: "Notebook Lenovo Yoga Slim 7i", descricao: "Notebook Lenovo Yoga Slim 7i"
  }), "Lenovo");
});

test("descarta anunciante informado como marca e infere Lenovo pelo título", () => {
  assert.equal(normalizarMarcaOferta({
    marca: "Fastshop BR", anunciante: "Fastshop BR",
    titulo: "Notebook Lenovo Yoga Slim 7i", descricao: "Notebook Lenovo Yoga Slim 7i"
  }), "Lenovo");
});

test("mantém marca vazia para produto genérico sem fabricante identificável", () => {
  for (const marca of ["", "-", "Genérica", "Loja Parceira"]) {
    assert.equal(normalizarMarcaOferta({
      marca, anunciante: "Loja Parceira",
      titulo: "Produto multiuso sem fabricante", descricao: "Oferta de produto multiuso"
    }), "");
  }
});

test("preenchimento de marca não altera os argumentos nem o resultado de makeId", () => {
  const mid = "12345";
  const url = "https://loja.example/oferta";
  const desc = "Oferta Lenovo Yoga Slim 7i";
  const esperado = "oferta-" + createHash("sha256").update(mid + "|" + url + "|" + desc).digest("hex").slice(0, 10);
  const antes = makeId(mid, url, desc);
  const oferta = { id: antes, marca: "", anunciante: "Fastshop BR", titulo: desc, descricao: desc };
  oferta.marca = normalizarMarcaOferta(oferta);
  const depois = makeId(mid, url, desc);
  assert.equal(antes, esperado);
  assert.equal(depois, esperado);
  assert.equal(oferta.id, antes);
  assert.equal(oferta.marca, "Lenovo");
});

test("arquivos críticos permanecem byte a byte íntegros", async () => {
  for (const [file, expected] of Object.entries(sha1Protegidos)) {
    const bytes = await readFile(new URL("../" + file, import.meta.url));
    assert.equal(createHash("sha1").update(bytes).digest("hex"), expected, file);
  }
});
