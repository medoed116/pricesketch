'use strict';
const assert = require('node:assert/strict');
const { rowsFromIss, normalizeRows } = require('./moex-futoi-normalize.cjs');

const payload = { securities: {
  columns: ['ticker','clgroup','pos','pos_long','pos_short','pos_long_num','pos_short_num','tradedate','systime'],
  data: [
    ['BR','FIZ',368523,516380,-147857,9477,3671,'2026-12-29','2026-12-29 19:45:13'],
    ['BR','YUR',-368523,90772,-459295,107,46,'2026-12-29','2026-12-29 19:45:13']
  ]
}};
const rows = rowsFromIss(payload);
const [snapshot] = normalizeRows(rows, { date: '2026-12-29' });
assert.equal(snapshot.ticker, 'BR');
assert.equal(snapshot.complete, true);
assert.equal(snapshot.balance, 'balanced');
assert.equal(snapshot.totals.long, 607152);
assert.equal(snapshot.totals.short, -607152);
assert.equal(snapshot.totals.net, 0);
assert.equal(snapshot.groups.FIZ.longCount, 9477);
assert.equal(snapshot.groups.YUR.shortCount, 46);

assert.throws(() => rowsFromIss({ securities: { columns: ['ticker'], data: [['BR']] } }), /отсутствуют поля/);
assert.throws(() => normalizeRows([{ ...rows[0], POS: 1 }]), /POS не равен/);
assert.throws(() => normalizeRows([{ ...rows[0], POS_SHORT: 10 }]), /Нарушены знаки/);
assert.throws(() => normalizeRows([rows[0], rows[0]]), /Дублирующая группа/);
assert.throws(() => normalizeRows(rows, { date: '2026-12-28' }), /Несовпадение даты/);
const incomplete = normalizeRows([rows[0]])[0];
assert.equal(incomplete.complete, false);
assert.equal(incomplete.balance, 'incomplete');
const mismatch = normalizeRows([rows[0], { ...rows[1], POS: -368522 }])[0];
assert.equal(mismatch.balance, 'net-mismatch');
console.log('MOEX FUTOI normalization: schema, signs, net checks, groups and dates passed');
