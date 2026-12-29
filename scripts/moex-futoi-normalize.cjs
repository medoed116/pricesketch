'use strict';

// Normalize official MOEX FUTOI rows. This module deliberately does not map
// two-character FUTOI tickers to perpetual contracts; that mapping requires
// official evidence and must be supplied by the caller.
const REQUIRED = Object.freeze([
  'SESS_ID', 'SEQNUM', 'TICKER', 'CLGROUP', 'POS', 'POS_LONG', 'POS_SHORT',
  'POS_LONG_NUM', 'POS_SHORT_NUM', 'TRADEDATE', 'TRADETIME', 'SYSTIME'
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
  if (typeof value !== 'number' && typeof value !== 'string') {
    throw new Error('Некорректное целое поле FUTOI: ' + field);
  }
  if (typeof value === 'string' && !/^-?\d+$/.test(value.trim())) {
    throw new Error('Некорректное целое поле FUTOI: ' + field);
  }
  const n = typeof value === 'number' ? value : Number(value.trim());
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
    const date = String(row.TRADEDATE ?? row.tradedate ?? '').trim();
    const tradeTime = String(row.TRADETIME ?? row.tradetime ?? '');
    const systime = String(row.SYSTIME ?? row.systime ?? '');
    const sessionId = safeInt(row.SESS_ID ?? row.sess_id, 'SESS_ID');
    const seqnum = safeInt(row.SEQNUM ?? row.seqnum, 'SEQNUM');
    if (!/^[A-Z0-9]{1,8}$/.test(ticker)) throw new Error('Некорректный TICKER в строке ' + i);
    if (!['FIZ', 'YUR'].includes(clgroup)) throw new Error('Неизвестный CLGROUP в строке ' + i);
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
    if (!validDate || (expectedDate && date !== expectedDate)) {
      throw new Error('Несовпадение даты FUTOI в строке ' + i);
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(tradeTime)) {
      throw new Error('Некорректный TRADETIME FUTOI в строке ' + i);
    }
    const systemTimeMatch = /^(\d{4}-\d{2}-\d{2}) ((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)$/.exec(systime);
    const systemDate = systemTimeMatch?.[1] ?? '';
    const validSystemDate = /^\d{4}-\d{2}-\d{2}$/.test(systemDate) &&
      Number.isFinite(Date.parse(systemDate)) && new Date(systemDate).toISOString().slice(0, 10) === systemDate;
    const validSystemTime = !!systemTimeMatch && validSystemDate;
    if (!validSystemTime) {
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
    // Each 5-minute publication is a separate snapshot. Never collapse a
    // whole trading date into one row; SEQNUM/SYSTIME identify the package.
    const key = [ticker, date, sessionId, seqnum, systime].join('|');
    const item = groups.get(key) ?? {
      ticker, date, tradeTime, systime, sessionId, seqnum, groups: {}
    };
    if (item.tradeTime !== tradeTime) throw new Error('Разное TRADETIME внутри снимка ' + key);
    if (item.groups[clgroup]) throw new Error('Дублирующая группа ' + key + '|' + clgroup);
    item.groups[clgroup] = { net: pos, long, short, longCount, shortCount };
    groups.set(key, item);
  }
  return [...groups.values()].map(item => {
    const fiz = item.groups.FIZ ?? null, yur = item.groups.YUR ?? null;
    const net = (fiz?.net ?? 0) + (yur?.net ?? 0);
    const complete = !!fiz && !!yur;
    return {
      ticker: item.ticker, date: item.date, tradeTime: item.tradeTime,
      systime: item.systime, sessionId: item.sessionId, seqnum: item.seqnum,
      complete, groups: item.groups,
      totals: {
        long: (fiz?.long ?? 0) + (yur?.long ?? 0),
        short: (fiz?.short ?? 0) + (yur?.short ?? 0),
        net, longCount: (fiz?.longCount ?? 0) + (yur?.longCount ?? 0),
        shortCount: (fiz?.shortCount ?? 0) + (yur?.shortCount ?? 0)
      },
      balance: complete && net === 0 ? 'balanced' : complete ? 'net-mismatch' : 'incomplete'
    };
  }).sort((a, b) => a.ticker.localeCompare(b.ticker) ||
    a.date.localeCompare(b.date) || a.systime.localeCompare(b.systime));
}

module.exports = { REQUIRED, rowsFromIss, normalizeRows };
