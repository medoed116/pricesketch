'use strict';
const assert = require('node:assert/strict');
const { rowsFromIss, normalizeRows } = require('./moex-futoi-normalize.cjs');

const columns = ['sess_id','seqnum','ticker','clgroup','pos','pos_long','pos_short',
  'pos_long_num','pos_short_num','tradedate','tradetime','systime'];
const payload = { securities: { columns, data: [
  [5991,1,'BR','FIZ',368523,516380,-147857,9477,3671,'2026-12-29','19:44:32','2026-12-29 19:45:13'],
  [5991,1,'BR','YUR',-368523,90772,-459295,107,46,'2026-12-29','19:44:32','2026-12-29 19:45:13'],
  [5991,2,'BR','FIZ',368600,516500,-147900,9478,3672,'2026-12-29','19:49:32','2026-12-29 19:50:13'],
  [5991,2,'BR','YUR',-368600,90800,-459400,108,47,'2026-12-29','19:49:32','2026-12-29 19:50:13']
]}};
const rows = rowsFromIss(payload);
const snapshots = normalizeRows(rows, { date: '2026-12-29' });
assert.equal(snapshots.length, 2, 'two intraday publications on one date must remain separate');
const [snapshot] = snapshots;
assert.equal(snapshot.ticker, 'BR');
assert.equal(snapshot.complete, true);
assert.equal(snapshot.balance, 'balanced');
assert.equal(snapshot.totals.long, 607152);
assert.equal(snapshot.totals.short, -607152);
assert.equal(snapshot.totals.net, 0);
assert.equal(snapshot.groups.FIZ.longCount, 9477);
assert.equal(snapshot.groups.YUR.shortCount, 46);

assert.throws(() => rowsFromIss({ securities: { columns: ['ticker'], data: [['BR']] } }), /отсутствуют поля/);
assert.throws(() => rowsFromIss({ securities: { columns: [...columns.filter(x => x !== 'tradetime'), 'moment'], data: [[5991,1,'BR','FIZ',1,1,0,1,0,'2026-12-29','19:44:32','2026-12-29 19:45:13']] } }), /TRADETIME/);
assert.throws(() => normalizeRows([{ ...rows[0], POS: 1 }]), /POS не равен/);
assert.throws(() => normalizeRows([{ ...rows[0], POS_SHORT: 10 }]), /Нарушены знаки/);
assert.throws(() => normalizeRows([{ ...rows[0], POS_LONG_NUM: null }]), /Некорректное целое поле FUTOI: POS_LONG_NUM/);
assert.throws(() => normalizeRows([{ ...rows[0], POS: '' }]), /Некорректное целое поле FUTOI: POS/);
assert.throws(() => normalizeRows([{ ...rows[0], SESS_ID: true }]), /Некорректное целое поле FUTOI: SESS_ID/);
assert.throws(() => normalizeRows([rows[0], rows[0]]), /Дублирующая группа/);
assert.throws(() => normalizeRows(rows, { date: '2026-12-28' }), /Несовпадение даты/);
assert.throws(() => normalizeRows([{ ...rows[0], TRADEDATE: '2026-02-30' }]), /Несовпадение даты/);
assert.throws(() => normalizeRows([{ ...rows[0], TRADEDATE: '2026-12-29T00:00:00' }]), /Несовпадение даты/);
assert.throws(() => normalizeRows([{ ...rows[0], TRADETIME: '25:00:00' }]), /Некорректный TRADETIME/);
assert.throws(() => normalizeRows([{ ...rows[0], SYSTIME: '19:45:13' }]), /Некорректный SYSTIME/);
assert.throws(() => normalizeRows([{ ...rows[0], SYSTIME: '2026-02-30 19:45:13' }]), /Некорректный SYSTIME/);
assert.throws(() => normalizeRows([rows[0], { ...rows[1], TRADETIME: '19:49:32' }]), /Разное TRADETIME/);
const incomplete = normalizeRows([rows[0]])[0];
assert.equal(incomplete.complete, false);
assert.equal(incomplete.balance, 'incomplete');
// Keep each row internally valid while making the combined participant net non-zero.
const mismatch = normalizeRows([rows[0], {
  ...rows[1], POS: -368522, POS_SHORT: -459294
}])[0];
assert.equal(mismatch.balance, 'net-mismatch');
console.log('MOEX FUTOI normalization: schema, signs, snapshot identity, groups and dates passed');
