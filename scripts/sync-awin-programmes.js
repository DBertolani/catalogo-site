'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const PUBLISHER_ID = '750521';
const API = 'https://api.awin.com';
const DATA_DIR = path.resolve(__dirname, '..', 'data');

function normalizeDomain(value) {
  try {
    const url = new URL(/^https?:\/\//i.test(String(value || '')) ? value : 'https://' + value);
    return url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch { return ''; }
}

async function requestJson(url, token, options = {}) {
  const requestUrl = new URL(url);\n  requestUrl.searchParams.set('accessToken', token);\n  const response = await fetch(requestUrl, {
    ...options,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/json',
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 240);
    throw new Error('Awin API HTTP ' + response.status + ': ' + detail);
  }
  return response.json();
}

async function main() {
  const token = String(process.env.AWIN_TOKEN || '').trim();
  if (!token) throw new Error('AWIN_TOKEN não configurado; sincronização Awin cancelada sem sobrescrever dados.');

  const programmes = await requestJson(
    API + '/publishers/' + PUBLISHER_ID + '/programmes?relationship=joined',
    token
  );
  if (!Array.isArray(programmes) || !programmes.length) {
    throw new Error('Awin retornou diretório vazio; preservando o último snapshot válido.');
  }

  const advertisers = programmes.map((item) => ({
    advertiserId: Number(item.id),
    name: String(item.name || '').trim(),
    displayUrl: normalizeDomain(item.displayUrl),
    validDomains: Array.isArray(item.validDomains) ? item.validDomains.map((entry) => normalizeDomain(entry.domain || entry)).filter(Boolean) : [],
    logoUrl: String(item.logoUrl || '').trim(),
    primarySector: String(item.primarySector || '').trim(),
    feedEnabled: Boolean(item.feedEnabled ?? item.hasProductFeed ?? item.feedAvailable ?? item.productFeedEnabled ?? false)
  })).filter((item) => Number.isInteger(item.advertiserId) && item.advertiserId > 0 && item.name);

  if (advertisers.length < 92) throw new Error('Awin retornou apenas ' + advertisers.length + ' anunciantes válidos; eram esperados pelo menos 92. Snapshot anterior preservado.');

  const promotions = [];
  const pageSize = 200;
  for (let page = 1; page <= 100; page += 1) {\n    if (page > 1) await new Promise((resolve) => setTimeout(resolve, 3100));
    const batch = await requestJson(
      API + '/publisher/' + PUBLISHER_ID + '/promotions',
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filters: {
            advertiserIds: advertisers.map((item) => item.advertiserId),
            membership: 'joined',
            status: 'active',
            type: 'all',
            regionCodes: ['BR']
          },
          pagination: { page, pageSize }
        })
      }
    );
    const rows = Array.isArray(batch) ? batch : (batch.data || batch.promotions || []);
    if (!Array.isArray(rows) || !rows.length) break;
    promotions.push(...rows);
    const totalPages = Number(batch.pagination?.totalPages || batch.meta?.totalPages || 0);
    if (totalPages && page >= totalPages) break;
    if (!totalPages && rows.length < pageSize) break;
  }

  await fs.mkdir(DATA_DIR, { recursive: true });
  const stamp = new Date().toISOString();
  await fs.writeFile(path.join(DATA_DIR, 'lojas-awin.json'), JSON.stringify({
    rede: 'awin', publisherId: PUBLISHER_ID, total: advertisers.length,
    atualizado_em: stamp, anunciantes: advertisers
  }, null, 2) + '\n');
  await fs.writeFile(path.join(DATA_DIR, 'promocoes-awin.json'), JSON.stringify({
    rede: 'awin', publisherId: PUBLISHER_ID, total: promotions.length,
    atualizado_em: stamp, promocoes: promotions
  }, null, 2) + '\n');
  console.log('Awin: ' + advertisers.length + ' anunciantes joined e ' + promotions.length + ' promoções/cupons ativos sincronizados.');
}

main().catch((error) => {
  console.error('Falha na sincronização do diretório Awin:', error.message);
  process.exitCode = 1;
});
