'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const PUBLISHER_ID = '750521';
const API = 'https://api.awin.com';
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const EXPECTED_ADVERTISERS = 92;

function normalizeDomain(value) {
  try {
    const url = new URL(/^https?:\/\//i.test(String(value || '')) ? value : 'https://' + value);
    return url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch { return ''; }
}

async function requestJson(url, token, {
  fetchImpl = fetch,
  timeoutMs = 20000,
  method = 'GET',
  headers = {},
  body
} = {}) {
  const requestUrl = new URL(url);
  requestUrl.searchParams.set('accessToken', token);
  const response = await fetchImpl(requestUrl, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const raw = await response.text();
  if (!response.ok) {
    throw new Error(
      'HTTP ' + response.status + ' em ' + requestUrl.pathname
      + (response.status === 429 ? ' (rate-limit; Retry-After=' + (response.headers.get('retry-after') || 'não informado') + ')' : '')
      + '; resposta: ' + raw.slice(0, 320)
    );
  }
  try { return raw ? JSON.parse(raw) : null; }
  catch { throw new Error('Resposta JSON inválida em ' + requestUrl.pathname + '; trecho: ' + raw.slice(0, 320)); }
}

function normalizeAdvertiser(item = {}) {
  const advertiserId = Number(item.advertiserId ?? item.id ?? item.merchant_id);
  const validDomains = Array.isArray(item.validDomains)
    ? item.validDomains.map((entry) => normalizeDomain(entry?.domain || entry)).filter(Boolean)
    : [];
  const displayUrl = normalizeDomain(item.displayUrl || item.dominio || item.domain);
  if (displayUrl && !validDomains.includes(displayUrl)) validDomains.push(displayUrl);
  return {
    advertiserId,
    name: String(item.name || item.nome || '').trim(),
    displayUrl,
    validDomains,
    logoUrl: String(item.logoUrl || item.logo_url || '').trim(),
    primarySector: String(item.primarySector || item.primary_sector || '').trim(),
    feedEnabled: Boolean(item.feedEnabled ?? item.hasProductFeed ?? item.feedAvailable ?? item.productFeedEnabled ?? false)
  };
}

function mergeAdvertisers(...groups) {
  const byId = new Map();
  for (const group of groups) {
    for (const raw of Array.isArray(group) ? group : []) {
      const item = normalizeAdvertiser(raw);
      if (!Number.isInteger(item.advertiserId) || item.advertiserId <= 0 || !item.name) continue;
      const previous = byId.get(item.advertiserId) || {};
      byId.set(item.advertiserId, {
        ...previous,
        ...item,
        displayUrl: item.displayUrl || previous.displayUrl || '',
        validDomains: [...new Set([...(previous.validDomains || []), ...(item.validDomains || [])])],
        logoUrl: item.logoUrl || previous.logoUrl || '',
        primarySector: item.primarySector || previous.primarySector || '',
        feedEnabled: item.feedEnabled || previous.feedEnabled || false
      });
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

async function readJson(filePath, fallback = null) {
  try { return JSON.parse(await fs.readFile(filePath, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function writeJsonAtomic(filePath, value, fsImpl = fs) {
  await fsImpl.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = filePath + '.tmp';
  await fsImpl.writeFile(tempPath, JSON.stringify(value, null, 2) + '\n');
  await fsImpl.rename(tempPath, filePath);
}

async function syncAwinProgrammes({
  token = process.env.AWIN_TOKEN,
  fetchImpl = fetch,
  dataDir = DATA_DIR,
  configuredAdvertisers,
  logger = console,
  timeoutMs = 20000,
  expectedAdvertisers = EXPECTED_ADVERTISERS
} = {}) {
  const apiKey = String(token || '').trim();
  if (!apiKey) {
    logger.warn('[Awin] AWIN_TOKEN ausente; diretório e promoções não consultados. Catálogo principal continuará.');
    return { skipped: true, advertisers: 0, promotions: 0 };
  }

  const directoryPath = path.join(dataDir, 'lojas-awin.json');
  const promotionsPath = path.join(dataDir, 'promocoes-awin.json');
  const previousDirectory = await readJson(directoryPath, {});
  const previousAdvertisers = Array.isArray(previousDirectory?.anunciantes) ? previousDirectory.anunciantes : [];
  let configured = configuredAdvertisers;
  if (!Array.isArray(configured)) {
    const config = await readJson(path.resolve(__dirname, '..', 'config', 'anunciantes-awin.json'), {});
    configured = (config.anunciantes || []).filter((item) => item.ativo !== false);
  }

  let apiAdvertisers = [];
  try {
    const programmes = await requestJson(
      API + '/publishers/' + PUBLISHER_ID + '/programmes?relationship=joined',
      apiKey,
      { fetchImpl, timeoutMs }
    );
    if (!Array.isArray(programmes)) throw new Error('Resposta inesperada: esperado array de programas.');
    apiAdvertisers = programmes.map((item) => normalizeAdvertiser(item))
      .filter((item) => Number.isInteger(item.advertiserId) && item.advertiserId > 0 && item.name);
    if (apiAdvertisers.length < expectedAdvertisers) {
      logger.warn('[Awin] API programmes retornou ' + apiAdvertisers.length + ' anunciantes válidos; referência operacional: ' + expectedAdvertisers + '. Usando união com config e snapshot anterior, sem interromper o catálogo.');
    }
  } catch (error) {
    logger.warn('[Awin] Aviso ao consultar programmes: ' + (error?.message || error) + '. Snapshot anterior/configuração serão usados.');
  }

  const advertisers = mergeAdvertisers(configured, previousAdvertisers, apiAdvertisers);
  if (advertisers.length) {
    const stamp = new Date().toISOString();
    await writeJsonAtomic(directoryPath, {
      rede: 'awin',
      publisherId: PUBLISHER_ID,
      total: advertisers.length,
      expectedAdvertisers,
      complete: advertisers.length >= expectedAdvertisers,
      atualizado_em: stamp,
      anunciantes: advertisers
    });
    logger.log('[Awin] Diretório salvo: ' + advertisers.length + ' anunciantes (API: ' + apiAdvertisers.length + ', config/snapshot preservados quando necessário).');
  } else {
    logger.warn('[Awin] Nenhum anunciante disponível; arquivo lojas-awin.json não foi sobrescrito.');
  }

  let promotionCount = null;
  if (advertisers.length) {
    try {
      // A API legada oficial de Retrieve Offers usa POST com filtros e paginação.
      const rows = [];
      const pageSize = 200;
      for (let page = 1; page <= 100; page += 1) {
        if (page > 1) await new Promise((resolve) => setTimeout(resolve, 3100));
        const batch = await requestJson(
          API + '/publisher/' + PUBLISHER_ID + '/promotions',
          apiKey,
          {
            fetchImpl,
            timeoutMs,
            method: 'POST',
            body: {
              filters: {
                advertiserIds: advertisers.map((item) => item.advertiserId),
                membership: 'joined',
                status: 'active',
                type: 'all',
                regionCodes: ['BR']
              },
              pagination: { page, pageSize }
            }
          }
        );
        const pageRows = Array.isArray(batch) ? batch : (batch?.data || batch?.promotions || []);
        if (!Array.isArray(pageRows)) throw new Error('Resposta inesperada: lista de promoções ausente na página ' + page + '.');
        if (!pageRows.length) break;
        rows.push(...pageRows);
        const totalPages = Number(batch?.pagination?.totalPages || batch?.meta?.totalPages || 0);
        if ((totalPages && page >= totalPages) || (!totalPages && pageRows.length < pageSize)) break;
      }
      const stamp = new Date().toISOString();
      await writeJsonAtomic(promotionsPath, {
        rede: 'awin',
        publisherId: PUBLISHER_ID,
        total: rows.length,
        atualizado_em: stamp,
        promocoes: rows
      });
      promotionCount = rows.length;
      logger.log('[Awin] Promoções/cupons ativos sincronizados: ' + promotionCount + '.');
    } catch (error) {
      logger.warn('[Awin] Aviso ao consultar promotions: ' + (error?.message || error) + '. Snapshot promocoes-awin.json anterior preservado.');
    }
  }

  return { skipped: false, advertisers: advertisers.length, apiAdvertisers: apiAdvertisers.length, promotions: promotionCount };
}

module.exports = { syncAwinProgrammes, normalizeAdvertiser, mergeAdvertisers, requestJson };

if (require.main === module) {
  syncAwinProgrammes().catch((error) => {
    console.warn('[Awin] Aviso inesperado no diretório auxiliar:', error?.message || error);
    // A camada auxiliar nunca deve impedir a atualização principal do catálogo.
  });
}
