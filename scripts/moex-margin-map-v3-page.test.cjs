'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('public/moex-margin-map-v3/index.html', 'utf8');
assert.match(html, /MOEX Margin Map V3\.1/);
assert.match(html, /https:\/\/moex-margin-map-ps27\.auburnolm18\.chatgpt\.site\/\?v=2/);
assert.match(html, /не являются реальными ценами принудительной ликвидации/);
assert.match(html, /oi-m5-v3\.1-prospective/);
assert.match(html, /data\/oi-m5-v3-live\/oi-v3-live\.json/);
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length, 1, 'expected one inline script');
const source = scripts[0][1];
new vm.Script(source, { filename: 'moex-margin-map-v3-page.js' });

const NOW = 1_798_543_200_000;
class FixedDate extends Date {
  static now() { return NOW; }
}

class FakeElement {
  constructor(id = '') {
    this.id = id;
    this.textContent = '';
    this.innerHTML = '';
    this.value = id === 'liveInstrument' ? 'IMOEXF' : '';
    this.style = {};
    this.children = [];
    this.listeners = {};
    this.classList = { add: () => {}, remove: () => {} };
  }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  dispatch(type, event = {}) {
    assert.equal(typeof this.listeners[type], 'function', 'expected event handler');
    return this.listeners[type](event);
  }
}

const ids = [
  'status', 'checked', 'coverage', 'coverageTable', 'decision', 'error',
  'reportFile', 'clear', 'liveStatus', 'liveUpdated', 'liveInstrument',
  'liveMap', 'refreshLive',
];
const elements = Object.fromEntries(ids.map(id => [id, new FakeElement(id)]));
const documentListeners = {};
const document = {
  visibilityState: 'visible',
  getElementById: id => elements[id] || (elements[id] = new FakeElement(id)),
  createElement: tag => new FakeElement(tag),
  addEventListener: (type, callback) => { documentListeners[type] = callback; },
};

function instrument(price) {
  return {
    referencePrice: price,
    lastClosedBar: '2026-12-29 09:20',
    lastTrade: '2026-12-29 09:24:04',
    bars: 12,
    scenarioOffsetPct: 0.2,
    zones: { below: [], above: [] },
  };
}
function snapshot({ checkedAt = new Date(NOW - 5_000).toISOString(), omit = null } = {}) {
  const instruments = {
    IMOEXF: instrument(2170),
    CNYRUBF: instrument(12.306),
    USDRUBF: instrument(82.38),
  };
  if (omit) delete instruments[omit];
  return {
    version: 1,
    method: 'oi-m5-v3.1-live-scenario',
    status: 'provisional',
    checkedAt,
    instruments,
  };
}
const requests = [];
let currentPayload = snapshot();
const fetchMock = async (url, options) => {
  requests.push({ url, options });
  if (currentPayload instanceof Error) throw currentPayload;
  const payload = currentPayload;
  return { ok: true, status: 200, json: async () => payload };
};
let intervalCallback;
let intervalMs;
const window = {
  setInterval(callback, ms) {
    intervalCallback = callback;
    intervalMs = ms;
    return 1;
  },
};

async function settle() {
  await new Promise(resolve => setImmediate(resolve));
}

async function main() {
  vm.runInNewContext(source, { document, window, fetch: fetchMock, Date: FixedDate });

  await settle();
  assert.equal(requests.length, 1, 'page must fetch the live snapshot on startup');
  assert.match(requests[0].url, /^https:\/\/raw\.githubusercontent\.com\/medoed116\/pricesketch\/data\/oi-m5-v3-live\/oi-v3-live\.json\?t=1798543200000$/);
  assert.equal(requests[0].options.cache, 'no-store');
  assert.equal(elements.liveStatus.textContent, 'Предварительные данные');
  assert.match(elements.liveMap.innerHTML, /2.?170/);
  assert.match(elements.liveUpdated.textContent, /2026-12-29/);

  currentPayload = snapshot();
  currentPayload.instruments.IMOEXF = instrument(2171);
  elements.refreshLive.dispatch('click');
  await settle();
  assert.equal(requests.length, 2, 'manual refresh must fetch a new snapshot');
  assert.match(elements.liveMap.innerHTML, /2.?171/);

  currentPayload = snapshot({ checkedAt: new Date(NOW - 26 * 60 * 1000).toISOString() });
  elements.refreshLive.dispatch('click');
  await settle();
  assert.equal(elements.liveStatus.textContent, 'Нет свежих данных');
  assert.match(elements.liveMap.textContent, /Снимок устарел/);

  currentPayload = snapshot({ omit: 'USDRUBF' });
  elements.refreshLive.dispatch('click');
  await settle();
  assert.equal(elements.liveStatus.textContent, 'Нет свежих данных');
  assert.match(elements.liveMap.textContent, /Неполный набор инструментов/);

  currentPayload = new Error('network unavailable');
  elements.refreshLive.dispatch('click');
  await settle();
  assert.equal(elements.liveStatus.textContent, 'Нет свежих данных');
  assert.match(elements.liveMap.textContent, /network unavailable/);

  assert.equal(intervalMs, 60_000, 'automatic refresh interval must be 60 seconds');
  const beforeHiddenTick = requests.length;
  document.visibilityState = 'hidden';
  intervalCallback();
  await settle();
  assert.equal(requests.length, beforeHiddenTick, 'hidden page must not poll');
  document.visibilityState = 'visible';
  documentListeners.visibilitychange();
  await settle();
  assert.equal(requests.length, beforeHiddenTick + 1, 'returning to visible page must refresh');
  assert.equal(elements.liveStatus.textContent, 'Нет свежих данных', 'network failure must not leave stale map marked fresh');

  console.log('MOEX Margin Map V3.1 page runtime test passed: live fetch, cache bypass, render, manual/periodic/visibility refresh, stale and incomplete rejection, network error');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
