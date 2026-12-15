
function respond(data, status, cacheControl) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": cacheControl || "no-store" } });
}

async function selectRows(baseUrl, serviceKey, table, select, extra = {}) {
  const url = new URL(baseUrl + "/rest/v1/" + table);
  url.searchParams.set("select", select);
  url.searchParams.set("limit", "2000");
  for (const [key, value] of Object.entries(extra)) url.searchParams.set(key, value);
  const response = await fetch(url, {
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      Accept: "application/json",
      "Accept-Profile": "afiliados"
    },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(table + " HTTP " + response.status);
  const rows = await response.json();
  return Array.isArray(rows) ? rows : [];
}

export async function onRequestGet(context) {
  const env = context?.env || {};
  const baseUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const serviceKey = String(env.SUPABASE_SERVICE_KEY || env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!baseUrl || !serviceKey) return respond({ ok: false, error: "Configuração indisponível." }, 503, "no-store");
  try {
    const [configRows, awinRows, lomadeeRows] = await Promise.all([
      selectRows(baseUrl, serviceKey, "config_filtro_telegram", "ativo,palavras_permitidas,palavras_bloqueadas", { id: "eq.1" }),
      selectRows(baseUrl, serviceKey, "anunciantes_awin", "nome,modo_nicho,ativo", { ativo: "eq.true" }),
      selectRows(baseUrl, serviceKey, "anunciantes_lomadee", "nome,dominio,modo_nicho,ativo", { ativo: "eq.true" })
    ]);
    return respond({
      ok: true,
      config: configRows[0] || { ativo: false, palavras_permitidas: [], palavras_bloqueadas: [] },
      anunciantes: [...awinRows, ...lomadeeRows].map(row => ({
        nome: String(row.nome || ""),
        dominio: String(row.dominio || ""),
        modo_nicho: row.modo_nicho === "importar_tudo" ? "importar_tudo" : "filtrar_nicho",
        ativo: row.ativo === true
      }))
    }, 200, "public, max-age=300, stale-while-revalidate=600");
  } catch (error) {
    console.error("Falha ao ler configuração pública de nicho:", error?.message || error);
    return respond({ ok: false, error: "Não foi possível carregar a configuração de nicho." }, 503, "no-store");
  }
}
