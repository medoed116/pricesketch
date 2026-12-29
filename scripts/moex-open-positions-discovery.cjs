'use strict';

// Read-only discovery of MOEX's official open-position export contract.
// Uses Node's normal TLS verification plus the isolated CA bundle prepared
// by the existing mmu7-live-iss workflow. No cookies, credentials or writes.
const fs = require('node:fs');
const path = require('node:path');

const PAGES = [
  ['IMOEXF', 'https://www.moex.com/ru/derivatives/perpetual-futures/IMOEXF'],
  ['CNYRUBF', 'https://www.moex.com/ru/derivatives/perpetual-futures/CNYRUBF'],
  ['USDRUBF', 'https://www.moex.com/ru/derivatives/perpetual-futures/USDRUBF'],
  ['OPEN_POSITIONS', 'https://www.moex.com/ru/derivatives/open-positions']
];
const MAX_HTML = 5 * 1024 * 1024;
const MAX_SCRIPT = 8 * 1024 * 1024;
const MAX_SCRIPTS = 24;
const TIMEOUT_MS = 20000;
const allowedHost = host => host === 'moex.com' || host.endsWith('.moex.com');

async function readLimited(response, maxBytes) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error('Ответ превышает лимит ' + maxBytes + ' байт');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function getOnce(url, maxBytes) {
  const requested = new URL(url);
  if (requested.protocol !== 'https:' || !allowedHost(requested.hostname)) {
    throw new Error('Запрещённый URL: ' + requested.origin);
  }
  const response = await fetch(requested, {
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'user-agent': 'PriceSketch-MOEX-source-audit/1.0', accept: 'application/json,text/html,application/javascript,*/*;q=0.5' }
  });
  const finalUrl = new URL(response.url);
  if (!allowedHost(finalUrl.hostname) || finalUrl.protocol !== 'https:') {
    throw new Error('Недопустимый redirect: ' + finalUrl.origin);
  }
  if (!response.ok) throw new Error('HTTP ' + response.status + ' для ' + requested.pathname);
  const body = await readLimited(response, maxBytes);
  return { status: response.status, url: finalUrl.href, headers: {
    contentType: response.headers.get('content-type'),
    lastModified: response.headers.get('last-modified'),
    cacheControl: response.headers.get('cache-control'),
    date: response.headers.get('date')
  }, body };
}

async function get(url, maxBytes) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await getOnce(url, maxBytes);
    } catch (error) {
      lastError = error;
      if (attempt === 2) break;
      await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  throw lastError;
}

function sectionOf(payload, key) {
  if (payload && !Array.isArray(payload) && typeof payload === 'object' && payload[key] !== undefined) return payload;
  if (Array.isArray(payload)) return payload.find(item =>
    item && !Array.isArray(item) && typeof item === 'object' && item[key] !== undefined
  ) ?? null;
  return null;
}

function attributes(html, name) {
  const values = [];
  const re = new RegExp(`\\b${name}\\s*=\\s*(["'])(.*?)\\1`, 'gi');
  for (const match of html.matchAll(re)) values.push(match[2].replace(/&amp;/g, '&'));
  return values;
}
function titleOf(html) {
  return html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() ?? null;
}
function candidate(value, base) {
  try {
    const url = new URL(value.replace(/\\u002f/g, '/').replace(/\\\//g, '/'), base);
    if (url.protocol !== 'https:' || !allowedHost(url.hostname)) return null;
    const pathAndQuery = url.pathname + (url.search ? '?' + [...url.searchParams.keys()].sort().join('&') : '');
    return { origin: url.origin, path: pathAndQuery };
  } catch { return null; }
}
function scanCandidates(source, base) {
  const found = new Map();
  const patterns = [
    /(?:https?:)?\/\/[^"'\\\s<>]+/gi,
    /(?:\/[A-Za-z0-9_./?=&%-]{3,})/g
  ];
  for (const re of patterns) {
    for (const match of source.matchAll(re)) {
      const raw = match[0].replace(/\\u0026/g, '&').replace(/[),;]+$/, '');
      if (!/(csv|xlsx|download|export|open.?positions|position|\/api\/|\/iss\/)/i.test(raw)) continue;
      const item = candidate(raw, base);
      if (item) found.set(item.origin + item.path, item);
    }
  }
  return [...found.values()].slice(0, 120);
}


function findOpenPositionEvidence(source) {
  const terms = /open[-_ ]?position|openpositions|position[-_ ]?online|long[_-]?short|pos_long|pos_short/ig;
  const snippets = [];
  const seen = new Set();
  for (const match of source.matchAll(terms)) {
    const start = Math.max(0, match.index - 260);
    const end = Math.min(source.length, match.index + match[0].length + 420);
    const snippet = source.slice(start, end).replace(/\\s+/g, ' ').trim();
    if (!seen.has(snippet)) {
      seen.add(snippet);
      snippets.push(snippet);
    }
    if (snippets.length >= 24) break;
  }
  return snippets;
}


function findApiCallEvidence(source) {
  const patterns = [
    new RegExp('fetchOpenPositionsData[\\s\\S]{0,1800}', 'gi'),
    new RegExp('open-position-online[\\s\\S]{0,900}', 'gi'),
    new RegExp('open-position[/]instruments[\\s\\S]{0,700}', 'gi')
  ];
  const found = [];
  const seen = new Set();
  for (const re of patterns) {
    for (const match of source.matchAll(re)) {
      const snippet = match[0].replace(/\s+/g, ' ').trim();
      if (!seen.has(snippet)) {
        seen.add(snippet);
        found.push(snippet);
      }
      if (found.length >= 30) return found;
    }
  }
  return found;
}


function findAdapterEvidence(source) {
  const terms = [
    /buildFetchIssJsonData/ig,
    /issEndpoint/ig,
    /buildRequestUrl/ig,
    /isAdapterEndpoint/ig,
    /fetchIssJsonData/ig,
    /apiBaseUrl|adapterBaseUrl|baseURL/ig
  ];
  const snippets = [];
  const seen = new Set();
  for (const re of terms) {
    for (const match of source.matchAll(re)) {
      const start = Math.max(0, match.index - 2200);
      const end = Math.min(source.length, match.index + match[0].length + 3200);
      const snippet = source.slice(start, end).replace(/\\s+/g, ' ').trim();
      if (!seen.has(snippet)) {
        seen.add(snippet);
        snippets.push(snippet);
      }
      if (snippets.length >= 30) return snippets;
    }
  }
  return snippets;
}

function findWebpackModuleEvidence(source, moduleId) {
  if (!Number.isInteger(Number(moduleId))) return null;
  const marker = new RegExp('(?:^|[,{])\\s*' + Number(moduleId) + ':function\\([^)]*\\)\\s*\\{', 'g');
  const match = marker.exec(source);
  if (!match) return null;
  const open = source.indexOf('{', match.index);
  let depth = 0;
  let quote = null;
  let escapedChar = false;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escapedChar) escapedChar = false;
      else if (ch === '\\') escapedChar = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(match.index, i + 1);
    }
  }
  return source.slice(match.index, Math.min(source.length, match.index + 20000));
}

async function inspectPage(label, url) {
  const page = await get(url, MAX_HTML);
  const scripts = [...new Set(attributes(page.body, 'src')
    .filter(x => /\.js(?:[?#]|$)/i.test(x))
    .map(x => new URL(x, page.url).href)
    .filter(x => allowedHost(new URL(x).hostname)))].slice(0, MAX_SCRIPTS);
  const anchors = attributes(page.body, 'href')
    .map(x => candidate(x, page.url)).filter(Boolean);
  const candidates = new Map(scanCandidates(page.body, page.url).map(x => [x.origin + x.path, x]));
  for (const item of anchors) {
    if (/(csv|xlsx|download|export|open.?positions|position|\/api\/|\/iss\/)/i.test(item.path)) {
      candidates.set(item.origin + item.path, item);
    }
  }
  const scriptResults = [];
  for (const src of scripts) {
    try {
      const js = await get(src, MAX_SCRIPT);
      const matches = scanCandidates(js.body, js.url);
      for (const item of matches) candidates.set(item.origin + item.path, item);
      scriptResults.push({ path: new URL(js.url).pathname, status: js.status, bytes: Buffer.byteLength(js.body), candidateCount: matches.length, openPositionEvidence: findOpenPositionEvidence(js.body), apiCallEvidence: findApiCallEvidence(js.body), adapterEvidence: findAdapterEvidence(js.body), adapterModule5423: findWebpackModuleEvidence(js.body, 5423) });
    } catch (error) {
      scriptResults.push({ path: new URL(src).pathname, error: String(error.message).slice(0, 240) });
    }
  }
  return {
    label, requestedUrl: url, finalUrl: page.url, status: page.status,
    title: titleOf(page.body), bytes: Buffer.byteLength(page.body), headers: page.headers,
    scriptCount: scripts.length, scripts: scriptResults, openPositionEvidence: findOpenPositionEvidence(page.body), apiCallEvidence: findApiCallEvidence(page.body),
    exportAndApiCandidates: [...candidates.values()].slice(0, 160)
  };
}


async function probeContractMetadata(secId) {
  const urls = [
    `https://iss.moex.com/iss/engines/futures/markets/forts/securities/${encodeURIComponent(secId)}.json?iss.meta=off`,
    `https://iss.moex.com/iss/securities/${encodeURIComponent(secId)}.json?iss.meta=off`
  ];
  const attempts = [];
  for (const url of urls) {
    try {
      const response = await get(url, 1024 * 1024);
      let payload = null;
      try { payload = JSON.parse(response.body); } catch (error) {}
      const sections = Array.isArray(payload) ? payload : [];
      const rows = [];
      for (const section of sections) {
        if (!section || typeof section !== 'object' || Array.isArray(section)) continue;
        for (const [key, value] of Object.entries(section)) {
          if (Array.isArray(value) && value.some(row => row && typeof row === 'object' &&
            ('underlying_asset' in row || 'secid' in row || 'SECID' in row))) {
            rows.push({ section: key, rows: value });
          }
        }
      }
      attempts.push({ url, status: response.status, sections: rows });
    } catch (error) {
      attempts.push({ url, error: String(error.message).slice(0, 240) });
    }
  }
  const underlyingAssets = [...new Set(attempts.flatMap(a => (a.sections ?? []).flatMap(s =>
    s.rows.map(row => row.underlying_asset).filter(Boolean)
  )))];
  return { secId, attempts, underlyingAssets };
}

async function probeHistoricalPositions(secId, assetCode, dates) {
  const results = [];
  for (const date of dates) {
    const url = `https://web.moex.com/moex-web-iss-api/api/v1/open-position/F/${encodeURIComponent(assetCode)}?lang=ru&date=${encodeURIComponent(date)}`;
    try {
      const response = await get(url, 1024 * 1024);
      let payload = null;
      let parseError = null;
      try { payload = JSON.parse(response.body); } catch (error) { parseError = String(error.message).slice(0, 160); }
      const section = sectionOf(payload, 'openpositions');
      const rows = Array.isArray(section?.openpositions) ? section.openpositions : [];
      results.push({ date, status: response.status, rowCount: rows.length,
        timestamps: [...new Set(rows.map(row => [row.tradedate, row.tradetime].filter(Boolean).join(' ')))],
        sample: rows[0] ?? null, parseError, headers: response.headers });
    } catch (error) {
      results.push({ date, error: String(error.message).slice(0, 240) });
    }
  }
  return { secId, assetCode, results };
}

async function probeOnlinePositions(label, assetCode) {
  const url = `https://web.moex.com/moex-web-iss-api/api/v2/open-position-online/F/${encodeURIComponent(assetCode)}?lang=ru`;
  const response = await get(url, 1024 * 1024);
  const contentType = response.headers.contentType ?? '';
  let payload = null;
  let parseError = null;
  try { payload = JSON.parse(response.body); } catch (error) { parseError = String(error.message).slice(0, 240); }
  const section = sectionOf(payload, 'openpositions');
  const rows = Array.isArray(section?.openpositions) ? section.openpositions : null;
  const first = rows?.[0] ?? null;
  const expectedFields = ['tradedate', 'tradetime'];
  const rowFields = first && typeof first === 'object' ? Object.keys(first) : [];
  return {
    label, assetCode, requestedUrl: url, finalUrl: response.url, status: response.status,
    contentType, rootType: Array.isArray(payload) ? 'array' : typeof payload,
    rootLength: Array.isArray(payload) ? payload.length : null,
    rootPreview: Array.isArray(payload) ? payload.slice(0, 2) : payload,
    topLevelKeys: payload && typeof payload === 'object' ? Object.keys(payload) : [],
    rowCount: rows?.length ?? null,
    firstRow: first,
    firstRowFields: rowFields,
    missingExpectedFields: first ? expectedFields.filter(key => !(key in first)) : expectedFields,
    parseError,
    headers: response.headers
  };
}


async function probeOpenPositionInstruments() {
  const url = 'https://web.moex.com/moex-web-iss-api/api/v2/open-position-online/instruments/F?lang=ru';
  const response = await get(url, 2 * 1024 * 1024);
  let payload = null;
  let parseError = null;
  try { payload = JSON.parse(response.body); } catch (error) { parseError = String(error.message).slice(0, 240); }
  const envelope = Array.isArray(payload) ? payload[1] : payload;
  const assets = Array.isArray(envelope?.assets) ? envelope.assets : null;
  const targetCodes = ['IMOEXF', 'CNYRUBF', 'USDRUBF'];
  const targetTerms = ['IMOEX', 'CNYRUB', 'USD/RUB', 'USDRUB', 'рубль', 'индекс мосбиржи'];
  const relevantAssets = assets?.filter(asset => targetTerms.some(term =>
    `${asset.asset_code ?? ''} ${asset.title ?? ''}`.toLocaleLowerCase('ru').includes(term.toLocaleLowerCase('ru'))
  )) ?? [];
  const serialized = assets ? JSON.stringify(assets) : '';
  return {
    requestedUrl: url,
    finalUrl: response.url,
    status: response.status,
    contentType: response.headers.contentType ?? '',
    rootType: Array.isArray(payload) ? 'array' : typeof payload,
    rootLength: Array.isArray(payload) ? payload.length : null,
    envelopeKeys: envelope && typeof envelope === 'object' ? Object.keys(envelope) : [],
    assetCount: assets?.length ?? null,
    targetMatches: Object.fromEntries(targetCodes.map(code => [code, serialized.includes(code)])),
    sampleAssets: assets?.slice(0, 5) ?? null,
    relevantAssets,
    parseError,
    headers: response.headers
  };
}

function hasRequiredApiFailures(onlinePositionProbes, instrumentProbe) {
  const probesFailed = onlinePositionProbes.length !== 3 || onlinePositionProbes.some(x =>
    x.error || x.status !== 200 || !x.rowCount || x.missingExpectedFields?.length
  );
  const instrumentsFailed = instrumentProbe?.error || instrumentProbe?.status !== 200 || !instrumentProbe?.assetCount;
  return Boolean(probesFailed || instrumentsFailed);
}

async function main() {
  const results = [];
  for (const [label, url] of PAGES) {
    try {
      const result = await inspectPage(label, url);
      results.push(result);
      console.log(label, result.status, 'htmlBytes=', result.bytes,
        'scripts=', result.scriptCount, 'candidates=', result.exportAndApiCandidates.length);
    } catch (error) {
      results.push({ label, requestedUrl: url, error: String(error.message).slice(0, 500) });
      console.error(label, 'FAILED:', error.message);
    }
  }
  let instrumentProbe;
  try { instrumentProbe = await probeOpenPositionInstruments(); }
  catch (error) { instrumentProbe = { error: String(error.message).slice(0, 500) }; }

  // Probe catalog asset codes that match the three underlying markets.
  // These are candidates from MOEX's own instrument titles, not yet a
  // confirmed SECID -> asset_code mapping; preserve that distinction.
  const candidateBySecId = [
    { secId: 'IMOEXF', assetCode: 'IMOEX' },
    { secId: 'CNYRUBF', assetCode: 'CNY' },
    { secId: 'USDRUBF', assetCode: 'Si' }
  ];
  const onlinePositionProbes = [];
  for (const item of candidateBySecId) {
    try {
      const probe = await probeOnlinePositions(item.secId, item.assetCode);
      onlinePositionProbes.push({ ...probe, mappingStatus: 'catalog-title-candidate; SECID linkage not yet verified' });
      console.log('ONLINE_POSITIONS', item.secId, 'asset=', item.assetCode, probe.status,
        'rows=', probe.rowCount, 'fields=', probe.firstRowFields.join(','));
    } catch (error) {
      onlinePositionProbes.push({ label: item.secId, assetCode: item.assetCode, error: String(error.message).slice(0, 500) });
      console.error('ONLINE_POSITIONS', item.secId, 'asset=', item.assetCode, 'FAILED:', error.message);
    }
  }
  console.log('OPEN_POSITION_INSTRUMENTS', instrumentProbe.status, 'assets=', instrumentProbe.assetCount, 'targets=', JSON.stringify(instrumentProbe.targetMatches));

  const contractMetadataProbes = [];
  for (const secId of ['IMOEXF', 'CNYRUBF', 'USDRUBF']) {
    contractMetadataProbes.push(await probeContractMetadata(secId));
  }
  const historicalPositionProbes = [];
  const historyDates = ['2026-12-29', '2026-12-28', '2026-12-25', '2026-12-24', '2026-12-23'];
  for (const item of candidateBySecId) {
    historicalPositionProbes.push(await probeHistoricalPositions(item.secId, item.assetCode, historyDates));
  }

  const report = {
    version: 2,
    checkedAt: new Date().toISOString(),
    method: 'official-moex-page-first-party-adapter-base-url-and-live-endpoint-probe',
    tls: 'Node certificate verification enabled; NODE_EXTRA_CA_CERTS supplied by existing workflow',
    credentialsUsed: false,
    results,
    onlinePositionProbes,
    instrumentProbe,
    contractMetadataProbes,
    historicalPositionProbes
  };
  fs.mkdirSync('artifacts', { recursive: true });
  fs.writeFileSync(path.join('artifacts', 'moex-open-positions-discovery.json'), JSON.stringify(report, null, 2) + '\n');
  const requiredPages = results.filter(x => x.label !== 'OPEN_POSITIONS');
  const pageProbeFailures = requiredPages.filter(x => x.error || x.status !== 200);
  if (pageProbeFailures.length) {
    console.warn('PAGE_HTML_DIAGNOSTIC_UNAVAILABLE:', pageProbeFailures.map(x => x.label).join(', '),
      '— non-fatal because the official online-position API is probed independently.');
  }
  if (hasRequiredApiFailures(onlinePositionProbes, instrumentProbe)) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { sectionOf, attributes, titleOf, candidate, scanCandidates, findOpenPositionEvidence, findApiCallEvidence, findAdapterEvidence, findWebpackModuleEvidence, probeOnlinePositions, probeOpenPositionInstruments, probeContractMetadata, probeHistoricalPositions, hasRequiredApiFailures };
