import fs from "node:fs/promises";

const BASE = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const KEY = String(process.env.SUPABASE_SERVICE_KEY || "").trim();
const APPLY = process.argv.includes("--apply");
const logFile = process.argv.find((arg, i) => i > 1 && !arg.startsWith("--"));
if (!logFile) throw new Error("Uso: node scripts/restore-regressed-offer-images.mjs <job-log.txt> [--apply]");
const raw = await fs.readFile(logFile, "utf8");
const records = [];
for (const line of raw.split(/\r?\n/)) {
  const start = line.indexOf("{");
  if (start < 0) continue;
  try {
    const row = JSON.parse(line.slice(start));
    const old = String(row.imagem_antiga || "");
    const current = String(row.nova_url || "");
    const host = new URL(old).hostname.toLowerCase();
    const allowedHost = host === "a-static.mlcdn.com.br" || host.endsWith(".mlcdn.com.br")
      || host === "telesco.pe" || host.endsWith(".telesco.pe");
    const rasterPath = /\.(?:jpe?g|png|webp|avif|gif)(?:$|[?#])/i.test(old);
    const invalid = !old || !current || old === current || !allowedHost || !rasterPath
      || !old.startsWith("https://") || /faviconV2|\.svg(?:$|[?#])|placeholder|no[-_]?image|logo\.png/i.test(old);
    if (!invalid && ["ofertas_fila", "ofertas"].includes(row.tabela) && row.id) {
      records.push({ table: row.tabela, id: row.id, old, current });
    }
  } catch {}
}
const unique = [...new Map(records.map(row => [row.table + ":" + row.id, row])).values()];
console.log("[Rollback] candidatos=" + unique.length + " modo=" + (APPLY ? "APLICAR" : "DRY-RUN"));
if (!APPLY) {
  for (const row of unique) console.log(JSON.stringify({ tabela: row.table, id: row.id, imagem_atual_esperada: row.current, restaurar: row.old }));
  console.log("Nenhuma alteração feita. Revise os candidatos e execute novamente com --apply.");
} else {
  if (!BASE || !KEY) throw new Error("SUPABASE_URL e SUPABASE_SERVICE_KEY são obrigatórios para --apply.");
  let restored = 0, skipped = 0;
  for (const row of unique) {
    const url = new URL(BASE + "/rest/v1/" + row.table);
    url.searchParams.set("id", "eq." + row.id);
    url.searchParams.set("imagem_url", "eq." + row.current);
    const response = await fetch(url, {
      method: "PATCH",
      headers: {
        apikey: KEY, Authorization: "Bearer " + KEY,
        "Content-Type": "application/json", Accept: "application/json",
        "Accept-Profile": "afiliados", "Content-Profile": "afiliados",
        Prefer: "return=representation"
      },
      body: JSON.stringify({ imagem_url: row.old }),
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error("PATCH " + row.table + "/" + row.id + " HTTP " + response.status + ": " + (await response.text()).slice(0, 240));
    const changed = await response.json();
    if (Array.isArray(changed) && changed.length) restored++;
    else skipped++;
  }
  console.log("[Rollback] restauradas=" + restored + " ignoradas_por_alteração_concorrente=" + skipped);
}
