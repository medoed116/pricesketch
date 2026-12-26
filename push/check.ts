// Изолированная проверка API, без настоящих подписок и отправки уведомлений.
import assert from 'node:assert/strict';
import webpush from 'web-push';
process.env.PUSH_DB = ':memory:';
process.env.PUSH_TOKEN = crypto.randomUUID();
process.env.PORT = '0';
process.env.TELEGRAM_BOT_TOKEN = 'demo';
process.env.TELEGRAM_CHAT_ID = '1';
const { server, monitor } = await import('./server');
const real = globalThis.fetch;
const events = [];
let fail = false;
webpush.sendNotification = async (_, body) => {
  if (fail) throw { statusCode: 503 };
  events.push(JSON.parse(body));
};
const request = (path, token, input?, method = input ? 'POST' : 'GET') => real('http://127.0.0.1:' + server.port + path,
  { method, headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify(input) });
try {
  const admin = process.env.PUSH_TOKEN;
  assert.equal((await request('/key', 'wrong')).status, 403);
  assert.ok((await (await request('/key', admin)).json()).key);
  const keys = { auth: 'demo', p256dh: 'demo' };
  assert.equal((await request('/register', admin, {subscription:{endpoint:'https://example.org',keys}})).status,400);
  const { secret } = await (await request('/register', admin, {subscription:{endpoint:'https://web.push.apple.com/example',keys}})).json();
  assert.ok(secret && events[0].test);
  const rule = { ticker: 'SBER', line: { type:'horizontal-line', points:[{price:100,time:60}],
    alert:{since:60,afterMinute:60,frame:'1m',activation:'one'} } };
  assert.equal((await request('/rules', secret, [rule])).status, 200);
  const id = 'device:' + secret;
  let revision = 1;
  globalThis.fetch = async url => {
    assert.ok(String(url).startsWith('https://medoed116.github.io/pricesketch/data/market/'));
    if (String(url).endsWith('manifest.json')) return Response.json({dataVersion:6});
    return Response.json({dataVersion:6, pages:1, updatedAt:new Date(revision * 1000).toISOString(),
      candles:[60,120].map(time=>({time,low:90,high:time===120 && revision>1 ? 101 : 99,open:95,close:96,volume:1}))});
  };
  await monitor(id);
  assert.equal(events.length, 1);
  revision++;
  fail = true;
  await monitor(id);
  fail = false;
  await monitor(id);
  await request('/rules', secret, [rule]);
  await monitor(id);
  assert.deepEqual(events.slice(1), [{ticker:'SBER',price:100,time:120,activation:'one'}]);
  const market = globalThis.fetch;
  const messages = [];
  globalThis.fetch = async (url,init) => {
    if (!String(url).startsWith('https://api.telegram.org/botdemo/')) return market(url);
    messages.push(JSON.parse(init.body).text);
    return Response.json({ok:true});
  };
  const reg = await request('/register',admin,{telegram:true,subscription:{endpoint:'https://web.push.apple.com/both',keys}});
  const both = (await reg.json()).secret;
  rule.line.alert.repeat = true;
  await request('/rules',both,[rule]);
  fail = true;
  await monitor('device:'+both);
  fail = false;
  await monitor('device:'+both);
  assert.equal(messages.length,2);
  assert.ok(messages[1].includes('SBER'));
  assert.equal(events.length,4);
  const only = await request('/register',admin,{telegram:true});
  assert.equal(only.status,200);
  await request('/rules', secret, undefined, 'DELETE');
  assert.equal((await request('/rules', secret, [rule])).status,410);
  console.log('PASS подписка, дополнение минуты, повтор после 503, одно срабатывание и отключение');
} finally { globalThis.fetch = real; server.stop(true); }
