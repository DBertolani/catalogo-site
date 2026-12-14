import { authorizeRequest, json } from '../_utils/telegram.js';
import {
  isOfficialMercadoLivreAffiliate, tagMercadoLivreUrl, resolveMercadoLivreUrl
} from '../_utils/affiliate-links.js';

export async function onRequestPost(context) {
  try {
    await authorizeRequest(context.request, context.env || {});
    const body = await context.request.json();
    const original = String(body?.url || '').trim();
    if (!/^https?:\/\//i.test(original)) return json({ ok: false, error: 'URL HTTP/HTTPS obrigatória.' }, 400);
    if (isOfficialMercadoLivreAffiliate(original)) {
      return json({ ok: true, url: original, original, preserved: true, tagged: false, badge: '' });
    }
    const resolved = await resolveMercadoLivreUrl(original);
    const tagged = tagMercadoLivreUrl(resolved.url);
    return json({
      ok: true, original, url: tagged.url, finalUrl: resolved.url,
      preserved: false, tagged: true,
      badge: 'Tag ML aplicada (opcional: substituir por meli.la com ref=)',
      metadata: { title: resolved.title, image: resolved.image, price: resolved.price }
    });
  } catch (error) {
    return json({ ok: false, error: error?.message || 'Falha ao resolver link Mercado Livre.' }, 422);
  }
}
