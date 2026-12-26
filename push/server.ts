import { Database } from 'bun:sqlite';
import webpush from 'web-push';
import { scanAlerts } from '../src/drawings/alert-scan';
import { normaliseFibonacciLevels, validFibonacciOptions } from '../src/drawings/fibonacci';
import { supportsAlert } from '../src/drawings/alert-rules';
import { findInstrument, timeframes } from '../src/data/instruments';

const base = 'https://medoed116.github.io/pricesketch/';
process.env.BASE_URL = base;
const admin = process.env.PUSH_TOKEN;
if (!admin || admin.length < 32) throw Error('Задайте PUSH_TOKEN длиной от 32 символов');
const db = new Database(process.env.PUSH_DB || '/data/push.sqlite', { create: true });
db.run('CREATE TABLE IF NOT EXISTS store (id TEXT PRIMARY KEY, value TEXT NOT NULL)');
const save = (id, data) => db.run('INSERT OR REPLACE INTO store VALUES (?,?)', [id, JSON.stringify(data)]);
const read = id => JSON.parse(db.query('SELECT value FROM store WHERE id=?').get(id)?.value ?? 'null');
const remove = id => db.run('DELETE FROM store WHERE id=?', [id]);
const keys = read('keys') ?? webpush.generateVAPIDKeys();
save('keys', keys);
webpush.setVapidDetails(base, keys.publicKey, keys.privateKey);
const hosts = ['web.push.apple.com', 'fcm.googleapis.com', 'updates.push.services.mozilla.com'];
function validSubscription(sub) {
  const url = new URL(sub.endpoint);
  return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
    hosts.includes(url.hostname) && typeof sub.keys.auth === 'string' && typeof sub.keys.p256dh === 'string';
}
function validRule({ ticker, line }) {
  if (!findInstrument(ticker) || !supportsAlert(line) || !Array.isArray(line.points)) return false;
  const count = ['horizontal-line','horizontal-ray','vertical-line'].includes(line.type) ? 1 : (line.type.endsWith('channel') || line.type === 'fib-extension') ? 3 : 2;
  return line.points.length === count && line.points.every(p => Number.isFinite(p.time) && Number.isFinite(p.price))
    && (line.levels === undefined || !!normaliseFibonacciLevels(line.levels))
    && (line.fibonacci === undefined || validFibonacciOptions(line.fibonacci))
    && (line.alert.repeat === undefined || typeof line.alert.repeat === 'boolean')
    && (line.type.startsWith('fib-') ? Number.isFinite(line.alert.ratio) : [undefined,0,1].includes(line.alert.ratio))
    && typeof line.alert.activation === 'string' && line.alert.activation.length > 0
    && Number.isFinite(line.alert.since) && (line.alert.afterMinute == null || Number.isFinite(line.alert.afterMinute))
    && (!line.alert.frame || timeframes.includes(line.alert.frame));
}
const send = (subscription, data) => webpush.sendNotification(subscription, JSON.stringify(data),
  { TTL: 86400, urgency: 'high', timeout: 12000 });

const bot = process.env.TELEGRAM_BOT_TOKEN;
const chat = process.env.TELEGRAM_CHAT_ID;
async function notifyTelegram(text:string) {
  if (!bot || !chat) throw Error();
  const response = await fetch('https://api.telegram.org/bot' + bot + '/sendMessage', {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(10000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chat,text}),
  });
  if (!response.ok || !(await response.json()).ok) throw Error();
}

export async function monitor(id) {
  const state = read(id);
  if (!state) return;
  const groups = Map.groupBy(state.rules.filter(r => !r.sent && (!r.queue?.length || r.line.alert.repeat)), r => r.ticker);
  for (const [ticker, rules] of groups) {
    let publication;
    const index = new Map(rules.map(r => [r.line, r]));
    try {
      await scanAlerts(ticker, [...index.keys()], AbortSignal.timeout(120000), {
        snapshot(_time, stamp) { publication = stamp; },
        alreadyChecked: stamp => rules.every(rule => rule.publication === stamp),
        cursor: line => index.get(line).cursor,
        active: () => true,
        remember(line, time) { index.get(line).cursor = time; },
        fire(line, event) {
          const rule = index.get(line);
          if (event.time <= (rule.last ?? -Infinity)) return;
          rule.last = event.time;
          (rule.queue ??= []).push(event);
        },
      });
      if (publication) for (const rule of rules) rule.publication = publication;
    } catch { console.warn(ticker, 'Проверка неполная, повтор через минуту'); }
    if (read(id)?.revision !== state.revision) return;
    save(id, state);
  }
  for (const item of state.rules) {
    if (!item.queue?.length) continue;
    const stale = () => read(id)?.revision !== state.revision;
    // Каналы подтверждают доставку независимо. При сбое повторяем только неотправленное.
    for (const event of item.queue) {
      if (stale()) return;
      const {price,time} = event;
      if (state.subscription && !event.push) {
        try {
          await send(state.subscription,{ ticker:item.ticker,price,time,activation:item.line.alert.activation });
          event.push = true;
        } catch (error) {
          if (stale()) return;
          if ([404,410].includes(error.statusCode)) {
            if (!state.telegram) { remove(id); return; }
            state.subscription = null;
          }
        }
        if (stale()) return;
        save(id,state);
      }
    }
    if (state.telegram) {
      const unsent = item.queue.filter(e => !e.telegram);
      for (let i=0;i<unsent.length;i+=40) {
        if (stale()) return;
        const batch = unsent.slice(i,i+40);
        const level = item.line.alert.ratio;
        const title = 'PriceSketch · '+item.ticker+' · '+item.line.type+(level === undefined ? '' : ' · '+level);
        const lines = batch.map(e => new Date(e.time*1000).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК · '+e.price);
        try { await notifyTelegram([title,...lines].join('\n')); } catch { break; }
        if (stale()) return;
        for (const event of batch) event.telegram = true;
        save(id,state);
      }
    }
    item.queue = item.queue.filter(e => (state.subscription && !e.push) || (state.telegram && !e.telegram));
    item.sent = !item.line.alert.repeat && !item.queue.length;
    save(id,state);
  }
}
async function cycle() {
  try {
    for (const {id} of db.query("SELECT id FROM store WHERE id LIKE 'device:%'").all()) await monitor(id);
  } catch { console.error('Ошибка фоновой проверки'); }
  finally { setTimeout(cycle, 60000); }
}
const headers = {
  'Access-Control-Allow-Origin': new URL(base).origin,
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Cache-Control': 'no-store',
};
export const server = Bun.serve({
  port: Number(process.env.PORT || 3000), maxRequestBodySize: 256 * 1024,
  async fetch(req) {
    const reply = (status, data = {}) => Response.json(data, { status, headers });
    if (req.method === 'OPTIONS') return reply(200);
    const path = new URL(req.url).pathname;
    if (path === '/health') return reply(200);
    const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
    if ((path === '/key' || path === '/register') && token !== admin) return reply(403);
    if (path === '/key' && token === admin) return reply(200, { key: keys.publicKey });
    try {
      if (path === '/register' && token === admin && req.method === 'POST') {
        const {subscription, telegram = false} = await req.json();
        if (typeof telegram !== 'boolean' || (!telegram && !subscription) || (subscription && !validSubscription(subscription))) return reply(400);
        if (telegram) await notifyTelegram('PriceSketch · Проверка уведомлений');
        if (subscription) await send(subscription, { test: true });
        const secret = crypto.randomUUID();
        for (const {id} of db.query("SELECT id FROM store WHERE id LIKE 'device:%'").all()) {
          if (subscription && read(id).subscription?.endpoint === subscription.endpoint) remove(id);
        }
        save('device:' + secret, { subscription, telegram, rules: [], revision: crypto.randomUUID() });
        return reply(200, { secret });
      }
      const id = 'device:' + token;
      const state = read(id);
      if (path !== '/rules') return reply(404);
      if (!state) return reply(410);
      if (req.method === 'GET') return reply(200, { count: state.rules.filter(rule => !rule.sent).length });
      if (req.method === 'DELETE') { remove(id); return reply(200); }
      if (req.method !== 'POST') return reply(405);
      const rules = await req.json();
      if (!Array.isArray(rules) || !rules.every(validRule)) return reply(400);
      const current = read(id);
      if (!current) return reply(403);
      const old = new Map(current.rules.map(r => [r.line.alert.activation, r]));
      current.rules = rules.map(({ticker,line}) => ({ ...old.get(line.alert.activation), ticker, line }));
      current.revision = crypto.randomUUID();
      save(id, current);
      return reply(200);
    } catch { return reply(400); }
  },
});
if (import.meta.main) void cycle();
