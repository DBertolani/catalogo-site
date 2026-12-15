'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const BASE = 'https://api.lomadee.com.br';
const DATA_DIR = path.resolve(__dirname, '..', 'data');

async function getPage(resource, key, page, limit = 20, extra = {}, {
  fetchImpl = fetch,
  timeoutMs = 20000
} = {}) {
  const url = new URL(BASE + resource);
  url.searchParams.set('page', String(page));
  url.searchParams.set('limit', String(limit));
  for (const [name, value] of Object.entries(extra)) {
    if (value !== undefined && value !== '') url.searchParams.set(name, String(value));
  }
  const response = await fetchImpl(url, {
    headers: { 'x-api-key': key, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  });
  const raw = await response.text();
  if (!response.ok) {
    throw new Error(
      'HTTP ' + response.status + ' em ' + resource
      + (response.status === 429 ? ' (rate-limit; Retry-After=' + (response.headers.get('retry-after') || 'não informado') + ')' : '')
      + '; resposta: ' + raw.slice(0, 320)
    );
  }
  try { return raw ? JSON.parse(raw) : {}; }
  catch { throw new Error('JSON inválido em ' + resource + '; trecho: ' + raw.slice(0, 320)); }
}

async function collect(resource, key, paginationKey, extra = {}, options = {}) {
  const all = [];
  for (let page = 1; page <= 200; page += 1) {
    const result = await getPage(resource, key, page, 20, extra, options);
    const rows = Array.isArray(result.data) ? result.data : [];
    all.push(...rows);
    const totalPages = Number(result[paginationKey]?.totalPages || result.meta?.totalPages || 0);
    if ((totalPages && page >= totalPages) || (!totalPages && rows.length < 20)) break;
  }
  return all;
}

async function readJson(filePath, fallback = {}) {
  try { return JSON.parse(await fs.readFile(filePath, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = filePath + '.tmp';
  await fs.writeFile(tempPath, JSON.stringify(value, null, 2) + '\n');
  await fs.rename(tempPath, filePath);
}

async function syncLomadee({
  key = process.env.LOMADEE_API_KEY,
  dataDir = DATA_DIR,
  fetchImpl = fetch,
  logger = console,
  timeoutMs = 20000
} = {}) {
  const apiKey = String(key || '').trim();
  if (!apiKey) {
    logger.warn('[Lomadee] LOMADEE_API_KEY ausente; sincronização ignorada e snapshots existentes preservados.');
    return { skipped: true };
  }

  const jobs = [
    ['marcas', () => collect('/affiliate/brands', apiKey, 'pagination', {}, { fetchImpl, timeoutMs })],
    ['ofertas', () => collect('/affiliate/campaigns', apiKey, 'meta', { types: 'Offer', status: 'onTime' }, { fetchImpl, timeoutMs })],
    ['cupons', () => collect('/affiliate/campaigns', apiKey, 'meta', { types: 'PersonalCoupon,GenericCoupon', status: 'onTime' }, { fetchImpl, timeoutMs })]
  ];
  const results = {};
  await Promise.all(jobs.map(async ([name, run]) => {
    try {
      results[name] = { ok: true, rows: await run() };
      logger.log('[Lomadee] ' + name + ': ' + results[name].rows.length + ' registros.');
    } catch (error) {
      results[name] = { ok: false, rows: [] };
      logger.warn('[Lomadee] Aviso na sincronização de ' + name + ': ' + (error?.message || error) + '. Snapshot anterior preservado.');
    }
  }));

  const stamp = new Date().toISOString();
  try {
    const brandsPath = path.join(dataDir, 'lojas-lomadee.json');
    const offersPath = path.join(dataDir, 'ofertas-lomadee.json');
    if (results.marcas.ok) {
      await writeJson(brandsPath, {
        rede: 'lomadee', atualizado_em: stamp,
        total: results.marcas.rows.length, marcas: results.marcas.rows
      });
    }
    if (results.ofertas.ok || results.cupons.ok) {
      const previous = await readJson(offersPath, {});
      const ofertas = results.ofertas.ok ? results.ofertas.rows : (previous.ofertas || []);
      const cupons = results.cupons.ok ? results.cupons.rows : (previous.cupons || []);
      await writeJson(offersPath, {
        rede: 'lomadee', atualizado_em: stamp,
        total: ofertas.length, ofertas, cupons
      });
    }
  } catch (error) {
    logger.warn('[Lomadee] Aviso ao gravar snapshots: ' + (error?.message || error) + '. A sincronização Awin não será afetada.');
  }

  return {
    skipped: false,
    marcas: results.marcas.ok ? results.marcas.rows.length : null,
    ofertas: results.ofertas.ok ? results.ofertas.rows.length : null,
    cupons: results.cupons.ok ? results.cupons.rows.length : null
  };
}

module.exports = { syncLomadee, getPage, collect };

if (require.main === module) {
  syncLomadee().catch((error) => {
    console.warn('[Lomadee] Aviso inesperado; etapa opcional encerrada sem bloquear Awin:', error?.message || error);
  });
}
