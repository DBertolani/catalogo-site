'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const BASE = 'https://api.lomadee.com.br';
const DATA_DIR = path.resolve(__dirname, '..', 'data');

async function getPage(resource, key, page, limit = 20, extra = {}) {
  const url = new URL(BASE + resource);
  url.searchParams.set('page', String(page));
  url.searchParams.set('limit', String(limit));
  for (const [name, value] of Object.entries(extra)) if (value !== undefined && value !== '') url.searchParams.set(name, String(value));
  const response = await fetch(url, {
    headers: { 'x-api-key': key, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error('Lomadee API HTTP ' + response.status + ' em ' + resource);
  return response.json();
}

async function collect(resource, key, paginationKey, extra = {}) {
  const all = [];
  for (let page = 1; page <= 200; page += 1) {
    const result = await getPage(resource, key, page, 20, extra);
    const rows = Array.isArray(result.data) ? result.data : [];
    all.push(...rows);
    const totalPages = Number(result[paginationKey]?.totalPages || result.meta?.totalPages || 0);
    if ((totalPages && page >= totalPages) || (!totalPages && rows.length < 20)) break;
  }
  return all;
}

async function main() {
  const key = String(process.env.LOMADEE_API_KEY || '').trim();
  if (!key) {
    console.warn('LOMADEE_API_KEY ausente; sincronização Lomadee ignorada. Snapshots existentes foram preservados.');
    return;
  }

  const [brands, offers, coupons] = await Promise.all([
    collect('/affiliate/brands', key, 'pagination'),
    collect('/affiliate/campaigns', key, 'meta', { types: 'Offer', status: 'onTime' }),
    collect('/affiliate/campaigns', key, 'meta', { types: 'PersonalCoupon,GenericCoupon', status: 'onTime' })
  ]);
  const stamp = new Date().toISOString();
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(path.join(DATA_DIR, 'lojas-lomadee.json'), JSON.stringify({
    rede: 'lomadee', atualizado_em: stamp, total: brands.length, marcas: brands
  }, null, 2) + '\n');
  await fs.writeFile(path.join(DATA_DIR, 'ofertas-lomadee.json'), JSON.stringify({
    rede: 'lomadee', atualizado_em: stamp, total: offers.length, ofertas: offers, cupons
  }, null, 2) + '\n');
  console.log('Lomadee: ' + brands.length + ' marcas, ' + offers.length + ' ofertas e ' + coupons.length + ' cupons ativos sincronizados.');
}

main().catch((error) => {
  console.error('Falha na sincronização Lomadee:', error.message);
  process.exitCode = 1;
});
