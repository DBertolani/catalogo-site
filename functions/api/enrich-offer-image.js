import { authorizeRequest, json, loadNetworkConfigs, resolveOfferImage, isValidStoredImage } from "../_utils/telegram.js";

export async function onRequestPost(context) {
  try {
    const auth = await authorizeRequest(context.request, context.env || {});
    const contentLength = Number(context.request.headers.get("Content-Length") || 0);
    if (contentLength > 16384) return json({ ok: false, error: "Solicitação muito grande." }, 413);
    const body = await context.request.json();
    const targetUrl = String(body?.url || body?.url_afiliado || body?.url_destino || "").trim();
    const network = String(body?.rede || "outros").trim().toLowerCase();
    const suppliedImage = String(body?.imagem_url || "").trim();
    if (isValidStoredImage(suppliedImage)) return json({ ok: true, imagem_url: suppliedImage, origem: "oferta" });
    const networks = await loadNetworkConfigs(auth);
    const imageUrl = await resolveOfferImage({ targetUrl, network, networks, auth });
    const config = networks.find((item) => item.rede === network);
    const logoUrl = String(config?.logo_url || "").trim();
    const origem = logoUrl && imageUrl === logoUrl ? "logo_anunciante"
      : imageUrl === "https://ofertasincriveis.deab.com.br/logo.png" ? "logo_deab" : "pagina_oferta";
    return json({ ok: true, imagem_url: imageUrl, origem });
  } catch (error) {
    const message = error?.message || "Falha ao enriquecer imagem.";
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500;
    return json({ ok: false, error: message }, status);
  }
}
