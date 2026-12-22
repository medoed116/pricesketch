// Изолированный subprocess-стенд. Никаких настоящих сетевых запросов и production-данных.
globalThis.fetch = (async input => {
  const url = new URL(String(input));
  const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
  if (url.hostname !== 'iss.moex.com') {
    if (process.env.REPEAT_SBER_H1 === '1' && url.pathname.includes('/data/market/') && !url.pathname.endsWith('/footprint.json')) return json({
      dataVersion: 4, updatedAt: '2026-12-01T12:00:00.000Z', pages: 1, candles: [
        { time: 1796126400, open: 90, high: 95, low: 85, close: 90, volume: 900 },
      ],
    });
    return new Response('', { status: 404 });
  }
  if (url.pathname.endsWith('/series.json')) {
    const prefix = url.searchParams.get('asset_code') === 'GOLD' ? 'GD' : 'NG';
    return json({ series: { columns: ['secid', 'start_date', 'expiration_date'], data: url.searchParams.get('start') === '0' ? [[prefix+'Z6', '2000-01-01', '2100-01-01']] : [] } });
  }
  const security = url.pathname.match(/securities\/([^/.]+)/)?.[1];
  if (!['IMOEXF','USDRUBF','IMOEX','SBER','GDZ6','NGZ6'].includes(security ?? '') || security === process.env.FAIL_OLD) return new Response('', { status: 503, headers: { 'Retry-After': '60' } });
  if (url.pathname.endsWith('/trades.json')) return json({ trades: { columns: [], data: [] } });
  if (!url.pathname.endsWith('/candles.json')) return json({ marketdata: { columns: ['TRADINGSTATUS'], data: [['C']] } });
  if (process.env.REPEAT_SBER_H1 === '1' && security === 'SBER' && url.searchParams.get('interval') === '60') {
    return json({ candles: { columns: ['begin','open','high','low','close','volume'],
      data: [['2026-12-18 13:00:00',100,105,95,101,20]] } });
  }
  return json({ candles: { columns: ['begin','open','high','low','close','volume'], data: url.searchParams.get('start') === '0' ? [[url.searchParams.get('till')+' 13:00:00',100,105,95,101,20]] : [] } });
}) as typeof fetch;
