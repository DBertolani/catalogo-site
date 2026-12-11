'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const AFFILIATE_ID = '750521';

function semAcentos(valor) {
  return String(valor ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function chaveLoja(valor) {
  return semAcentos(valor).replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function detectarDelimitador(texto) {
  const primeiraLinha = texto.split(/\r?\n/, 1)[0] || '';
  const contagem = (caractere) => (primeiraLinha.match(new RegExp(caractere === '\t' ? '\\t' : caractere, 'g')) || []).length;
  return contagem(';') > contagem(',') ? ';' : contagem('\t') > contagem(',') ? '\t' : ',';
}

function parseCsv(texto, delimitador) {
  const linhas = [];
  let linha = [];
  let campo = '';
  let aspas = false;
  for (let i = 0; i <= texto.length; i += 1) {
    const c = texto[i];
    if (aspas) {
      if (c === '"') {
        if (texto[i + 1] === '"') { campo += '"'; i += 1; }
        else aspas = false;
      } else if (c !== undefined) campo += c;
    } else if (c === '"' && campo.length === 0) aspas = true;
    else if (c === delimitador) { linha.push(campo); campo = ''; }
    else if (c === '\n' || c === undefined) {
      linha.push(campo.replace(/\r$/, ''));
      if (linha.some((v) => v.trim())) linhas.push(linha);
      linha = [];
      campo = '';
    } else campo += c;
  }
  if (!linhas.length) return [];
  const cabecalhos = linhas.shift().map((v) => semAcentos(v.replace(/^\uFEFF/, '')));
  return linhas.map((valores) => Object.fromEntries(cabecalhos.map((chave, i) => [chave, valores[i] ?? ''])));
}

function dataIso(valor) {
  const texto = String(valor || '').trim();
  if (!texto) return '';
  let match = texto.match(/^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/);
  if (match) return match[3] + '-' + match[2].padStart(2, '0') + '-' + match[1].padStart(2, '0');
  match = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return match[1] + '-' + match[2] + '-' + match[3];
  const data = new Date(texto);
  return Number.isNaN(data.getTime()) ? '' : data.toISOString().slice(0, 10);
}

function urlHttp(valor) {
  try {
    const url = new URL(String(valor || '').trim());
    return ['http:', 'https:'].includes(url.protocol) ? url : null;
  } catch { return null; }
}

function dataHojeBrasil() {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const valores = Object.fromEntries(partes.map((parte) => [parte.type, parte.value]));
  return valores.year + '-' + valores.month + '-' + valores.day;
}

async function carregarMapaLojas() {
  const mapa = new Map();
  const diretorioBlocos = path.join(DATA_DIR, 'blocos');
  let arquivos = [];
  try { arquivos = (await fs.readdir(diretorioBlocos)).filter((nome) => /^bloco-\d+\.json$/i.test(nome)); }
  catch (erro) { if (erro.code !== 'ENOENT') throw erro; }
  const destaquesPath = path.join(DATA_DIR, 'destaques.json');
  try { await fs.access(destaquesPath); arquivos.push('../destaques.json'); } catch {}
  for (const arquivo of arquivos) {
    const caminho = arquivo.startsWith('../') ? path.join(DATA_DIR, arquivo.slice(3)) : path.join(diretorioBlocos, arquivo);
    let produtos;
    try { produtos = JSON.parse(await fs.readFile(caminho, 'utf8')); } catch { continue; }
    if (!Array.isArray(produtos)) continue;
    for (const produto of produtos) {
      const loja = chaveLoja(produto.anunciante || produto.loja);
      const link = urlHttp(produto.link_afiliado);
      const merchantId = link?.searchParams.get('awinmid');
      if (loja && merchantId && /^\d+$/.test(merchantId) && !mapa.has(loja)) mapa.set(loja, merchantId);
    }
  }
  return mapa;
}

function criarIdCupom(registro, loja, codigo, destino) {
  const chave = [loja, codigo, registro.descricao, registro.data_inicio, registro.data_fim, destino].join('|');
  return 'cupom-' + crypto.createHash('sha256').update(chave, 'utf8').digest('hex').slice(0, 14);
}

async function main() {
  const csvUrl = String(process.env.AWIN_CUPONS_CSV_URL || '').trim();
  if (!csvUrl) {
    console.log('AWIN_CUPONS_CSV_URL não definida; sincronização de cupons ignorada.');
    return;
  }
  const origem = urlHttp(csvUrl);
  if (!origem) throw new Error('AWIN_CUPONS_CSV_URL precisa ser uma URL HTTP/HTTPS válida.');

  const response = await fetch(origem, { headers: { Accept: 'text/csv,text/plain,*/*' } });
  if (!response.ok) throw new Error('Falha ao baixar CSV de cupons: HTTP ' + response.status);
  const csv = await response.text();
  const registros = parseCsv(csv, detectarDelimitador(csv));
  if (!registros.length) throw new Error('CSV de cupons vazio ou sem registros.');

  const mapaLojas = await carregarMapaLojas();
  let configMarcas = { destaque: [], ativo: ['*'], bloqueado: [] };
  try {
    configMarcas = {
      destaque: [],
      ativo: ['*'],
      bloqueado: [],
      ...JSON.parse(await fs.readFile(path.join(DATA_DIR, 'marcas-config.json'), 'utf8'))
    };
  } catch (erro) { if (erro.code !== 'ENOENT') throw erro; }

  const normalizarLista = (itens) => new Set(
    (Array.isArray(itens) ? itens : []).map(chaveLoja).filter(Boolean)
  );
  const destaques = normalizarLista(configMarcas.destaque);
  const ativos = normalizarLista(configMarcas.ativo);
  const bloqueadas = normalizarLista(configMarcas.bloqueado);
  const permitirTodas = ativos.has('*');

  const campo = (registro, ...nomes) => {
    for (const nome of nomes) {
      const chave = semAcentos(nome);
      const valor = registro[chave];
      if (valor !== undefined && String(valor).trim() !== '') return String(valor).trim();
    }
    return '';
  };

  const hoje = dataHojeBrasil();
  const cupons = [];
  let expirados = 0;
  let semLojaAwin = 0;
  for (const registro of registros) {
    // A coluna "Importar" é intencionalmente ignorada: o FALSE padrão do
    // Google Sheets não deve bloquear a publicação de cupons preenchidos.
    const loja = campo(registro, 'anunciante', 'loja');
    const codigo = campo(registro, 'codigo', 'cupom');
    const linkDestino = campo(registro, 'link', 'url destino', 'url_destino');
    // Linhas vazias do template são descartadas somente quando faltam os
    // campos essenciais de anunciante, código ou link.
    if (!loja || !codigo || !linkDestino) continue;

    const destino = urlHttp(linkDestino);
    if (!destino) continue;
    const categoria = campo(registro, 'setor', 'categoria');
    const descricao = campo(registro, 'descricao');
    const fim = dataIso(campo(registro, 'data - para', 'data fim'));
    const inicio = dataIso(campo(registro, 'data - de', 'data inicio'));

    if (fim && fim < hoje) { expirados += 1; continue; }
    const chave = chaveLoja(loja);
    if (bloqueadas.has(chave)) continue;
    // Quando há uma lista explícita de lojas ativas, respeitá-la. O curinga
    // "*" mantém o comportamento de catálogo aberto; destaques também são
    // considerados aprovados mesmo sem repetição na lista "ativo".
    if (!permitirTodas && !ativos.has(chave) && !destaques.has(chave)) continue;

    const merchantId = mapaLojas.get(chave);
    if (!merchantId) { semLojaAwin += 1; continue; }

    const tracking = new URL('https://www.awin1.com/cread.php');
    tracking.searchParams.set('awinmid', merchantId);
    tracking.searchParams.set('awinaffid', AFFILIATE_ID);
    tracking.searchParams.set('clickref', 'cupons_site');
    tracking.searchParams.set('ued', destino.toString());

    cupons.push({
      id: criarIdCupom({ descricao, data_inicio: inicio, data_fim: fim }, loja, codigo, destino.toString()),
      loja,
      categoria,
      descricao,
      cupom: codigo,
      data_inicio: inicio || null,
      data_fim: fim || null,
      link_afiliado: tracking.toString(),
      _destaque: destaques.has(chave)
    });
  }

  cupons.sort((a, b) =>
    Number(b._destaque) - Number(a._destaque) ||
    a.loja.localeCompare(b.loja, 'pt-BR') ||
    a.descricao.localeCompare(b.descricao, 'pt-BR')
  );
  for (const cupom of cupons) delete cupom._destaque;
  await fs.mkdir(DATA_DIR, { recursive: true });
  const temporario = path.join(DATA_DIR, 'cupons.json.tmp');
  await fs.writeFile(temporario, JSON.stringify(cupons), 'utf8');
  await fs.rename(temporario, path.join(DATA_DIR, 'cupons.json'));
  console.log('Cupons publicados: ' + cupons.length + '; expirados descartados: ' + expirados + '; lojas sem merchant_id: ' + semLojaAwin + '.');
}

main().catch((erro) => {
  console.error('Erro na sincronização de cupons:', erro.message);
  process.exitCode = 1;
});
