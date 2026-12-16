import { expect, test } from 'bun:test';
import prices from './fixtures/smc-validation/idm-prices.json';
import { candles } from './fixtures/smc-validation/structure';
import { projectIdm } from '../src/trading-intelligence/smc/idm-chart-projection';
import { checkIdmLevels, idmDefaults as p } from '../src/trading-intelligence/smc/idm-chart-contract';
import { idmChartInput } from '../src/chart/idm-input';
import { defaultIdmSettings, normalizeIdmSettings } from '../src/chart/idm-settings';
import { drawIdm } from '../src/chart/idm-render';
import { IdmTask } from '../src/chart/idm-task';

test('Проекция отделяет pivot, бар BOS, подтверждение и получение', () => {
  const input = candles([...prices,14], 3000);
  expect(projectIdm({ ...input, asOf: 2999 }, p)).toEqual([]);
  expect(projectIdm({ ...input, bars: input.bars.slice(0,22) }, p)).toEqual([]);
  const [active] = projectIdm({ ...input, bars: input.bars.slice(0,23) }, p);
  expect(active).toEqual({ direction:'bullish', price:17, pivotTime:1260, bosTime:1320,
    confirmedAt:1380, availableAt:3000, endTime:null, endReasons:'' });
  expect(projectIdm(input, { ...p, maxAgeBars:1 })).toEqual([{ ...active, endTime:1380, endReasons:'run+CHoCH+max-age' }]);
});

test('Вход сохраняет перерыв и время снимка, отбрасывает открытую свечу', () => {
  const start = Date.parse('2026-12-10T10:00Z')/1000, later = start + 86400;
  const bars = candles([1,2,3]).bars.map((b,i) => ({ ...b, time:[start,later,later+60][i] }));
  const input = idmChartInput(bars,'SBER','1m',.01,'1',later+30);
  expect(input.bars).toHaveLength(1);
  expect(input.bars[0]).toMatchObject({ time:start, closeTime:start+60, availableAt:later+30 });
  expect(() => idmChartInput([bars[0],{ ...bars[1],time:start+10 }],'SBER','1m',.01,'1',later)).toThrow();
});

test('Настройки валидируют сохранённый стиль и независимые параметры', () => {
  expect(normalizeIdmSettings({})).toMatchObject({ enabled:false, history:false, style:'dashed', parameters:{swingLeft:2,swingRight:4,internalLeft:1,internalRight:1,maxAgeBars:null} });
  const s = normalizeIdmSettings({ enabled:true, style:'solid', bullColor:'#123456', history:true, parameters:{...p,maxAgeBars:9} });
  expect(normalizeIdmSettings(JSON.parse(JSON.stringify(s)))).toEqual(s);
  expect(() => normalizeIdmSettings({parameters:{...p,runTicks:-1}})).toThrow();
  expect(() => normalizeIdmSettings({width:0})).toThrow();
});

test('Worker отказывает до создания, отменяет предыдущий и освобождает порт', () => {
  const ports: any[] = [], results: unknown[] = [], errors: unknown[] = [];
  const task = new IdmTask(() => {
    const port = { terminated:false, data:null, postMessage(data: any){ this.data=data; }, terminate(){ this.terminated=true; } };
    ports.push(port); return port as unknown as Worker;
  });
  const input = candles(prices);
  const run = (bars=input.bars, parameters=p) => task.run({...input,bars},parameters,v=>results.push(v),e=>errors.push(e));
  run(candles(Array(501).fill(1)).bars); run(input.bars,{...p,swingLeft:0});
  expect(errors).toHaveLength(2); expect(ports).toHaveLength(0);
  run(); run();
  const reply = (port:any, levels:any) => port.onmessage({data:{id:port.data.id,levels}});
  expect(ports[0].terminated).toBe(true);
  reply(ports[0], []); expect(results).toEqual([]);
  reply(ports[1], []); expect(results).toEqual([[]]); expect(ports[1].terminated).toBe(true);
  run(); reply(ports[2],Array(24).fill(null)); expect(errors).toHaveLength(3); expect(ports[2].terminated).toBe(true);
  run(); task.cancel(); reply(ports[3],[]); expect(results).toEqual([[]]);
});

test('Линия начинается на BOS, подписи исчезают вне viewport, конец остаётся на баре', () => {
  const [l] = projectIdm(candles([...prices,14]), p);
  const calls: any[] = [];
  const g = new Proxy({}, {get: (_,key) => (...args: unknown[]) => calls.push([key,...args])}) as CanvasRenderingContext2D;
  drawIdm(g,100,100,[l],{...defaultIdmSettings,history:true},t=>(t-l.bosTime)/2-5,price=>price*2);
  expect(calls).toContainEqual(['moveTo',-5,34]); expect(calls).toContainEqual(['lineTo',25,34]);
  expect(calls.filter(x=>x[0]==='fillText')).toEqual([['fillText',l.endReasons,28,46]]);
  calls.length=0;
  drawIdm(g,100,100,[{...l,endTime:null,endReasons:''}],defaultIdmSettings,()=>8,()=>10);
  expect(calls).toContainEqual(['lineTo',100,10]); expect(calls).toContainEqual(['fillText','IDM',11,7]);
  expect(() => checkIdmLevels([{ ...l, extra:{} } as any],1)).toThrow();
});

test('Sweep и истечение срока различимы при выключенных подписях, фильтры скрывают уровни', () => {
  const input = candles([...prices,19]);
  const bars = input.bars.map((b,i) => i === 23 ? {...b,low:16.5} : b);
  const swept = projectIdm({...input,bars},p), expired = projectIdm(input,{...p,maxAgeBars:1});
  expect(swept[0].endReasons).toBe('sweep'); expect(expired[0].endReasons).toBe('max-age');
  const calls: PropertyKey[] = [];
  const g = new Proxy({}, {get:(_,key) => () => calls.push(key)}) as CanvasRenderingContext2D;
  const draw = (levels: typeof swept, s = {...defaultIdmSettings,history:true}) =>
    drawIdm(g,100,100,levels,{...s,labels:false},t=>(t-1300)/2,v=>v);
  draw(swept); expect(calls).toContain('arc'); expect(calls).not.toContain('fillText');
  calls.length=0;
  draw(expired); expect(calls).toContain('rect'); expect(calls).not.toContain('arc');
  calls.length=0;
  draw(swept,{...defaultIdmSettings,history:false}); draw(expired,{...defaultIdmSettings,bullish:false});
  expect(calls).not.toContain('stroke');
});
