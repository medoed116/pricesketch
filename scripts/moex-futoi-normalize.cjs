'use strict';

// Normalize official MOEX FUTOI rows. This module deliberately does not map
// two-character FUTOI tickers to perpetual contracts; that mapping requires
// official evidence and must be supplied by the caller.
const REQUIRED = Object.freeze([
  'TICKER', 'CLGROUP', 'POS', 'POS_LONG', 'POS_SHORT',
  'POS_LONG_NUM', 'POS_SHORT_NUM', 'TRADEDATE', 'SYSTIME'
]);

function rowsFromIss(payload) {
  const table = payload?.securities ?? payload?.futoi ?? payload;
  if (!Array.isArray(table?.columns) || !Array.isArray(table?.data)) {
    throw new Error('Некорректный формат ISS FUTOI: отсутствует таблица columns/data');
  }
  const columns = table.columns.map(x => String(x).toUpperCase());
  const missing = REQUIRED.filter(x => !columns.includes(x));
  if (missing.length) throw new Error('В FUTOI отсутствуют поля: ' + missing.join(', '));
  return table.data.map((values, index) => {
    if (!Array.isArray(values) || values.length !== columns.length) {
      throw new Error('Некорректная строка FUTOI #' + index);
    }
    return Object.fromEntries(columns.map((key, i) => [key, values[i]]));
  });
}

function safeInt(value, field) {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(n)) throw new Error('Некорректное целое поле FUTOI: ' + field);
  return n;
}
function normalizeRows(input, options = {}) {
  if (!Array.isArray(input) || input.length === 0) throw new Error('Пустой срез FUTOI');
  const expectedDate = options.date ?? null;
  const groups = new Map();
  for (const [i, row] of input.entries()) {
    const ticker = String(row.TICKER ?? row.ticker ?? '').trim().toUpperCase();
    const clgroup = String(row.CLGROUP ?? row.clgroup ?? '').trim().toUpperCase();
    const date = String(row.TRADEDATE ?? row.tradedate ?? '').slice(0, 10);
    const systime = String(row.SYSTIME ?? row.systime ?? '');
    if (!/^[A-Z0-9]{1,8}$/.test(ticker)) throw new Error('Некорректный TICKER в строке ' + i);
    if (!['FIZ', 'YUR'].includes(clgroup)) throw new Error('Неизвестный CLGROUP в строке ' + i);
    if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date) || (expectedDate && date !== expectedDate)) {
      throw new Error('Несовпадение даты FUTOI в строке ' + i);
    }
    if (!systime || !Number.isFinite(Date.parse(systime.replace(' ', 'T') + (/[zZ]|[+-]\\d\\d:\\d\\d$/.test(systime) ? '' : '+03:00')))) {
      throw new Error('Некорректный SYSTIME FUTOI в строке ' + i);
    }
    const pos = safeInt(row.POS ?? row.pos, 'POS');
    const long = safeInt(row.POS_LONG ?? row.pos_long, 'POS_LONG');
    const short = safeInt(row.POS_SHORT ?? row.pos_short, 'POS_SHORT');
    const longCount = safeInt(row.POS_LONG_NUM ?? row.pos_long_num, 'POS_LONG_NUM');
    const shortCount = safeInt(row.POS_SHORT_NUM ?? row.pos_short_num, 'POS_SHORT_NUM');
    if (long < 0 || short > 0 || longCount < 0 || shortCount < 0) {
      throw new Error('Нарушены знаки FUTOI: long должен быть >=0, short <=0');
    }
    if (pos !== long + short) throw new Error('POS не равен POS_LONG + POS_SHORT');
    const key = ticker + '|' + date;
    const item = groups.get(key) ?? { ticker, date, systime, groups: {} };
    if (item.groups[clgroup]) throw new Error('Дублирующая группа ' + key + '|' + clgroup);
    if (systime > item.systime) item.systime = systime;
    item.groups[clgroup] = { net: pos, long, short, longCount, shortCount };
    groups.set(key, item);
  }
  return [...groups.values()].map(item => {
    const fiz = item.groups.FIZ ?? null, yur = item.groups.YUR ?? null;
    const net = (fiz?.net ?? 0) + (yur?.net ?? 0);
    const complete = !!fiz && !!yur;
    return {
      ticker: item.ticker, date: item.date, systime: item.systime,
      complete, groups: item.groups,
      totals: {
        long: (fiz?.long ?? 0) + (yur?.long ?? 0),
        short: (fiz?.short ?? 0) + (yur?.short ?? 0),
        net, longCount: (fiz?.longCount ?? 0) + (yur?.longCount ?? 0),
        shortCount: (fiz?.shortCount ?? 0) + (yur?.shortCount ?? 0)
      },
      balance: complete && net === 0 ? 'balanced' : complete ? 'net-mismatch' : 'incomplete'
    };
  }).sort((a, b) => a.ticker.localeCompare(b.ticker));
}

module.exports = { REQUIRED, rowsFromIss, normalizeRows };
