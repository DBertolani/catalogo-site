import { authorizeRequest, json } from '../_utils/telegram.js';
import {
  findAwinAdvertiser, buildAwinLink, findLomadeeOrganization,
  createLomadeeShortLink, LOMADEE_CHANNELS, isLomadeeShortUrl
} from '../_utils/affiliate-links.js';

async function loadAwinDirectory(context) {
  const assets = context.env?.ASSETS;
  if (!assets?.fetch) return [];
  const response = await assets.fetch(new Request(new URL('/data/lojas-awin.json', context.request.url)));
  if (!response.ok) return [];
  const payload = await response.json();
  return Array.isArray(payload.anunciantes) ? payload.anunciantes : [];
}

export async function onRequestPost(context) {
  try {
    await authorizeRequest(context.request, context.env || {});
    const body = await context.request.json();
    const raw = String(body?.url || '').trim();
    const network = String(body?.rede || '').toLowerCase();
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
      return json({ ok: false, error: 'URL HTTP/HTTPS válida obrigatória.' }, 400);
    }

    if (network === 'lomadee') {
      if (isLomadeeShortUrl(raw)) return json({ ok: true, url: raw, rede: 'lomadee', preserved: true });
      const apiKey = String(context.env?.LOMADEE_API_KEY || '');
      const organizationId = await findLomadeeOrganization(raw, apiKey);
      if (!apiKey) return json({ ok: true, url: raw, warning: 'LOMADEE_API_KEY não configurada; link preservado e aguardando atribuição Lomadee.' });
      if (!organizationId) return json({ ok: false, error: 'Não foi possível identificar a marca Lomadee para este domínio.' }, 422);
      const channelId = String(body?.channelId || LOMADEE_CHANNELS.site);
      const result = await createLomadeeShortLink({
        url: raw, organizationId, channelId, apiKey
      });
      return json({ ok: true, ...result });
    }

    const advertisers = await loadAwinDirectory(context);
    const advertiser = findAwinAdvertiser(raw, advertisers);
    if (advertiser) return json({ ok: true, url: buildAwinLink(raw, advertiser), rede: 'awin', advertiserId: advertiser.advertiserId });
    if (network === 'mercadolivre') {
      const { tagMercadoLivreUrl, isOfficialMercadoLivreAffiliate } = await import('../_utils/affiliate-links.js');
      const result = tagMercadoLivreUrl(raw);
      return json({ ok: true, ...result, badge: result.tagged ? 'Tag ML aplicada (opcional: substituir por meli.la com ref=)' : '' });
    }

    return json({ ok: true, url: raw, rede: network || 'outros' });
  } catch (error) {
    const message = error?.message || 'Falha ao converter link afiliado.';
    const status = /autentica|sessão|acesso restrito/i.test(message) ? 401 : 500;
    return json({ ok: false, error: message }, status);
  }
}
