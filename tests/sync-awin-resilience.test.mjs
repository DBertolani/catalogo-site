import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { syncAwinProgrammes } = require("../scripts/sync-awin-programmes.js");
const { syncLomadee } = require("../scripts/sync-lomadee.js");

function advertisers(count) {
  return Array.from({ length: count }, (_, index) => ({
    merchant_id: String(1000 + index),
    nome: "Anunciante " + (index + 1),
    dominio: "loja" + (index + 1) + ".example.br",
    ativo: true
  }));
}

test("Awin mantém diretório/configuração e catálogo mesmo com 28 programas e promotions em rate-limit", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "awin-resiliente-"));
  const warnings = [];
  const calls = [];
  try {
    await writeFile(path.join(dataDir, "promocoes-awin.json"), JSON.stringify({
      rede: "awin", total: 1, promocoes: [{ id: "snapshot-anterior" }]
    }));
    const result = await syncAwinProgrammes({
      token: "token-teste",
      dataDir,
      configuredAdvertisers: advertisers(92),
      logger: { log() {}, warn(message) { warnings.push(String(message)); } },
      fetchImpl: async (input, options) => {
        const url = new URL(input);
        calls.push({ url, options });
        if (url.pathname.endsWith("/programmes")) {
          return Response.json(advertisers(28).map((item, index) => ({
            id: Number(item.merchant_id), name: item.nome,
            displayUrl: "https://" + item.dominio, logoUrl: "https://cdn.example/logo.png",
            primarySector: "Retail"
          })));
        }
        return new Response("rate limit promotions", {
          status: 429, headers: { "retry-after": "60" }
        });
      }
    });

    const directory = JSON.parse(await readFile(path.join(dataDir, "lojas-awin.json"), "utf8"));
    const promotions = JSON.parse(await readFile(path.join(dataDir, "promocoes-awin.json"), "utf8"));
    assert.equal(result.advertisers, 92);
    assert.equal(result.apiAdvertisers, 28);
    assert.equal(result.promotions, null);
    assert.equal(directory.total, 92);
    assert.equal(directory.complete, true);
    assert.equal(directory.anunciantes[0].advertiserId > 0, true);
    assert.equal(promotions.promocoes[0].id, "snapshot-anterior");
    assert.equal(calls.length, 2);
    assert.equal(calls[0].options.method || "GET", "GET");
    assert.equal(calls[1].options.method, "POST");
    assert.ok(warnings.some((message) => message.includes("92")));
    assert.ok(warnings.some((message) => message.includes("HTTP 429")));
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("Awin usa snapshot/config quando programmes falha e não propaga falha auxiliar", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "awin-fallback-"));
  const warnings = [];
  try {
    await mkdir(dataDir, { recursive: true });
    await writeFile(path.join(dataDir, "lojas-awin.json"), JSON.stringify({
      rede: "awin", total: 92, anunciantes: advertisers(92).map((item) => ({
        advertiserId: Number(item.merchant_id), name: item.nome,
        displayUrl: item.dominio, logoUrl: "", primarySector: "", feedEnabled: false
      }))
    }));
    const result = await syncAwinProgrammes({
      token: "token-teste",
      dataDir,
      configuredAdvertisers: [],
      logger: { log() {}, warn(message) { warnings.push(String(message)); } },
      fetchImpl: async (input) => {
        const url = new URL(input);
        if (url.pathname.endsWith("/programmes")) return new Response("indisponível", { status: 503 });
        return new Response("promoções indisponíveis", { status: 503 });
      }
    });
    assert.equal(result.advertisers, 92);
    assert.equal(result.promotions, null);
    assert.ok(warnings.some((message) => message.includes("HTTP 503")));
    assert.equal(JSON.parse(await readFile(path.join(dataDir, "lojas-awin.json"), "utf8")).total, 92);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("Lomadee não bloqueia catálogo e preserva snapshots quando a chave está ausente ou API falha", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "lomadee-fallback-"));
  const warnings = [];
  try {
    await writeFile(path.join(dataDir, "ofertas-lomadee.json"), JSON.stringify({
      rede: "lomadee", total: 1, ofertas: [{ id: "oferta-antiga" }], cupons: []
    }));
    const missingKey = await syncLomadee({
      key: "", dataDir, fetchImpl: async () => { throw new Error("não deveria chamar"); },
      logger: { warn(message) { warnings.push(String(message)); }, log() {} }
    });
    assert.equal(missingKey.skipped, true);

    const result = await syncLomadee({
      key: "key-teste", dataDir,
      logger: { warn(message) { warnings.push(String(message)); }, log() {} },
      fetchImpl: async (input) => {
        const url = new URL(input);
        if (url.pathname.endsWith("/brands")) return Response.json({ data: [{ id: "brand-1" }] });
        if (url.searchParams.get("types") === "Offer") {
          return new Response("rate limit offers", { status: 429, headers: { "retry-after": "30" } });
        }
        return Response.json({ data: [{ id: "coupon-1" }] });
      }
    });
    assert.equal(result.marcas, 1);
    assert.equal(result.ofertas, null);
    assert.equal(result.cupons, 1);
    const snapshot = JSON.parse(await readFile(path.join(dataDir, "ofertas-lomadee.json"), "utf8"));
    assert.equal(snapshot.ofertas[0].id, "oferta-antiga");
    assert.equal(snapshot.cupons[0].id, "coupon-1");
    assert.ok(warnings.some((message) => message.includes("LOMADEE_API_KEY ausente")));
    assert.ok(warnings.some((message) => message.includes("HTTP 429")));
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("workflow injeta tokens por Secrets e mantém Lomadee como etapa opcional", async () => {
  const workflow = await readFile(new URL("../.github/workflows/sync-awin.yml", import.meta.url), "utf8");
  assert.match(workflow, /AWIN_TOKEN:\s*\$\{\{\s*secrets\.AWIN_TOKEN\s*\}\}/);
  assert.match(workflow, /LOMADEE_API_KEY:\s*\$\{\{\s*secrets\.LOMADEE_API_KEY\s*\}\}/);
  assert.match(workflow, /continue-on-error:\s*true/);
});
