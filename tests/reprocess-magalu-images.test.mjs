import test from "node:test";
import assert from "node:assert/strict";
import { onRequestPost, __test } from "../functions/api/reprocess-magalu-images.js";

test("logo_influ_magalu não é foto de produto e foto mlcdn real continua válida", () => {
  assert.equal(__test.isValidMagaluProductImage("https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu.png"), false);
  assert.equal(__test.isValidMagaluProductImage("https://a-static.mlcdn.com.br/470x352/produto/loja/123/foto.jpeg"), true);
});

test("reprocess Magalu não sobrescreve nem perde telegram_post quando og:image é logo institucional", async () => {
  const originalFetch = globalThis.fetch;
  const telegramPhoto = "https://cdn1.telesco.pe/file/post-preservado.jpg";
  const logo = "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu.png";
  const productUrl = "https://www.magazinevoce.com.br/magazineadbertolani/p/item12345/";
  const patches = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.pathname === "/rest/v1/ofertas") return Response.json([]);
    if (url.pathname === "/rest/v1/ofertas_fila" && (init.method || "GET") === "GET") {
      return Response.json([{
        id: "fila-telegram", codigo_externo: "item12345", titulo: "Produto Magalu",
        imagem_url: telegramPhoto, imagem_origem: "telegram_post", url_afiliado: productUrl
      }]);
    }
    if (url.pathname === "/rest/v1/ofertas_fila" && init.method === "PATCH") {
      patches.push(JSON.parse(init.body));
      return new Response(null, { status: 204 });
    }
    if (url.href === productUrl) {
      return new Response('<meta property="og:image" content="' + logo + '">', {
        status: 200, headers: { "Content-Type": "text/html" }
      });
    }
    throw new Error("Requisição inesperada: " + url.href);
  };
  try {
    const request = new Request("https://site.example/functions/api/reprocess-magalu-images", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-cron-secret": "cron-test" },
      body: "{}"
    });
    const response = await onRequestPost({
      request,
      env: {
        SUPABASE_URL: "https://supabase.example", SUPABASE_ANON_KEY: "anon",
        SUPABASE_SERVICE_ROLE_KEY: "service-role", CRON_SECRET: "cron-test"
      }
    });
    const result = await response.json();
    assert.equal(result.failed, 1);
    assert.deepEqual(patches, []);
  } finally { globalThis.fetch = originalFetch; }
});
