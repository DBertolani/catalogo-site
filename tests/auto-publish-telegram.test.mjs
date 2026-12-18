import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { autoPublishTelegramEnabled, autoPublicarRascunhosTelegram, autoPublicarRascunhosTelegramSeguro, validarRascunhoAutoPublicacao } from "../functions/_utils/auto-publish.js";

const now = Date.parse("2026-12-18T12:00:00Z");
const row = (extra = {}) => ({
  id: "q1", status: "pendente", origem_chave: "awin:hash:abc", hash_dedup: "hash-abc",
  rede: "awin", anunciante: "Amazon", titulo: "Fone Bluetooth JBL Tune 520BT", preco_atual: 199.9,
  url_afiliado: "https://www.amazon.com.br/dp/B0TESTE", expira_em: "2026-12-20T12:00:00Z",
  validade_ate: "2026-12-25", ...extra
});
function mockDb({ curated = [], published = [], failCurated = false } = {}) {
  const calls = [];
  const state = { curated, published, queue: "pendente" };
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(input), method = init.method || "GET";
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path: url.pathname, query: url.searchParams, method, body });
    if (url.pathname.endsWith("/ofertas_fila") && method === "GET" && url.searchParams.get("status") === "eq.pendente") return Response.json([row()]);
    if (url.pathname.endsWith("/ofertas_curadas") && method === "GET" && url.searchParams.has("origem_chave")) return Response.json(state.curated.filter(x => x.origem_chave === "awin:hash:abc"));
    if (url.pathname.endsWith("/ofertas") && method === "GET" && url.searchParams.has("origem_chave")) return Response.json(state.published.filter(x => x.origem_chave === "awin:hash:abc"));
    if (url.pathname.endsWith("/ofertas_curadas") && method === "GET") return Response.json(state.curated);
    if (url.pathname.endsWith("/ofertas") && method === "GET") return Response.json(state.published);
    if (url.pathname.endsWith("/ofertas_curadas") && method === "POST") {
      if (failCurated) return Response.json({ message: "write failed" }, { status: 500 });
      state.curated.push({ id: "c1", origem_chave: body.origem_chave, ativo: true, url_destino: body.url_destino, expira_em: body.expira_em });
      return Response.json(state.curated);
    }
    if (url.pathname.endsWith("/ofertas_fila") && method === "PATCH") {
      state.queue = "aprovada";
      return Response.json([{ id: "q1", status: "aprovada" }]);
    }
    return Response.json([]);
  };
  return { state, calls, fetchImpl };
}
const auth = { baseUrl: "https://supabase.example", serviceKey: "test-service" };
const identity = [{ origem_chave: "awin:hash:abc", hash_dedup: "hash-abc" }];

test("flag ausente, false ou valor não permitido mantém fila sem auto-publicar", () => {
  for (const value of [undefined, "false", "TRUE", "TRUE-ish", "yes"]) assert.equal(autoPublishTelegramEnabled(value), false);
  assert.equal(autoPublishTelegramEnabled("true"), true);
  assert.equal(autoPublishTelegramEnabled("1"), true);
});
test("flag desligada preserva o caminho legado sem chamar a rotina de publicação", async () => {
  const source = await readFile(new URL("../functions/api/sync-telegram-channels.js", import.meta.url), "utf8");
  assert.ok(source.includes("autoPublishTelegramEnabled(context.env?.AUTO_PUBLISH_TELEGRAM)"));
  assert.ok(source.includes("{ auto_published: 0, kept_pending: draftsProcessed, auto_publish_errors: [] }"));
  assert.equal(autoPublishTelegramEnabled(undefined), false);
  assert.equal(autoPublishTelegramEnabled("false"), false);
});
test("item elegível grava curadoria, sincroniza público e só depois aprova fila", async () => {
  const db = mockDb();
  const result = await autoPublicarRascunhosTelegram({
    auth, identities: identity, now, fetchImpl: db.fetchImpl,
    syncPublishedOffer: async (_auth, offer) => db.state.published.push({ id: "p1", origem_chave: offer.origem_chave, ativo: true })
  });
  assert.equal(result.auto_published, 1);
  assert.equal(db.state.queue, "aprovada");
  const curated = db.calls.findIndex(x => x.method === "POST" && x.path.endsWith("/ofertas_curadas"));
  const queue = db.calls.findIndex(x => x.method === "PATCH" && x.path.endsWith("/ofertas_fila"));
  assert.ok(curated >= 0 && curated < queue);
});
test("loja genérica, preço zero, link HTTP e validade vencida ficam inelegíveis", () => {
  for (const invalid of [
    row({ anunciante: "Loja Parceira" }), row({ preco_atual: 0 }),
    row({ url_afiliado: "http://loja.example/item" }), row({ validade_ate: "2026-12-17" })
  ]) assert.equal(validarRascunhoAutoPublicacao(invalid, now).ok, false);
});
test("falha na curadoria mantém pendente, não sincroniza nem aprova e registra erro", async () => {
  const db = mockDb({ failCurated: true });
  let synced = false;
  const result = await autoPublicarRascunhosTelegram({
    auth, identities: identity, now, fetchImpl: db.fetchImpl,
    syncPublishedOffer: async () => { synced = true; }
  });
  assert.equal(result.kept_pending, 1);
  assert.equal(result.auto_publish_errors.length, 1);
  assert.match(result.auto_publish_errors[0], /^Fila q1:/);
  assert.equal(synced, false);
  assert.equal(db.state.queue, "pendente");
});
test("falha no espelho público mantém pendente mesmo após gravar curadoria", async () => {
  const db = mockDb();
  const result = await autoPublicarRascunhosTelegram({
    auth, identities: identity, now, fetchImpl: db.fetchImpl,
    syncPublishedOffer: async () => { throw new Error("falha pública"); }
  });
  assert.equal(result.kept_pending, 1);
  assert.equal(result.auto_publish_errors.length, 1);
  assert.equal(db.state.queue, "pendente");
});
test("URL vigente já publicada com outra origem não duplica curadoria nem aprova", async () => {
  const duplicate = { id: "c-old", origem_chave: "outra-origem", url_destino: "https://www.amazon.com.br/dp/B0TESTE", ativo: true, expira_em: "2026-12-21T00:00:00Z" };
  const db = mockDb({ curated: [duplicate] });
  const result = await autoPublicarRascunhosTelegram({
    auth, identities: identity, now, fetchImpl: db.fetchImpl, syncPublishedOffer: async () => {}
  });
  assert.equal(result.kept_pending, 1);
  assert.equal(db.state.curated.length, 1);
  assert.equal(db.state.queue, "pendente");
});
test("origem já curada e publicada é idempotente e não insere nova curadoria", async () => {
  const existing = { id: "c1", origem_chave: "awin:hash:abc", url_destino: "https://www.amazon.com.br/dp/B0TESTE", ativo: true, expira_em: "2026-12-21T00:00:00Z" };
  const publicRow = { id: "p1", origem_chave: "awin:hash:abc", ativo: true };
  const db = mockDb({ curated: [existing], published: [publicRow] });
  const result = await autoPublicarRascunhosTelegram({
    auth, identities: identity, now, fetchImpl: db.fetchImpl, syncPublishedOffer: async () => {}
  });
  assert.equal(result.auto_published, 1);
  assert.equal(db.calls.some(x => x.method === "POST" && x.path.endsWith("/ofertas_curadas")), false);
});

test("exceção na auto-publicação é isolada e não propaga HTTP 500 após salvar rascunhos", async () => {
  const result = await autoPublicarRascunhosTelegramSeguro({
    auth, identities: identity,
    fetchImpl: async () => { throw new Error("Falha de conexão Supabase com Bearer segredo-de-teste"); }
  }, 2);
  assert.equal(result.auto_published, 0);
  assert.equal(result.kept_pending, 2);
  assert.equal(result.auto_publish_errors.length, 1);
  assert.match(result.auto_publish_errors[0], /Falha de conexão Supabase/);
  assert.doesNotMatch(result.auto_publish_errors[0], /segredo-de-teste/);
});
