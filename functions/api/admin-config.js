// Entrega apenas configurações públicas necessárias ao login do painel.
export async function onRequestGet(context) {
  const env = context?.env || {};
  const url = String(env.SUPABASE_URL || "").trim();
  const anonKey = String(env.SUPABASE_ANON_KEY || "").trim();
  if (!url || !anonKey) {
    return new Response(JSON.stringify({ ok: false, error: "Supabase não configurado no Cloudflare Pages." }), {
      status: 503,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
    });
  }
  return new Response(JSON.stringify({ ok: true, supabaseUrl: url, supabaseAnonKey: anonKey, schema: "afiliados", bucket: "ofertas-imagens" }), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}
