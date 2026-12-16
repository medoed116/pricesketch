import { expect, test } from 'bun:test';
import prices from './fixtures/smc-validation/idm-prices.json';
import { candles } from './fixtures/smc-validation/structure';
import { projectIdm } from '../src/trading-intelligence/smc/idm-chart-projection';
import { checkIdmLevels, idmDefaults as p } from '../src/trading-intelligence/smc/idm-chart-contract';
import { idmChartInput } from '../src/chart/idm-input';
import { defaultIdmSettings, normalizeIdmSettings, readIdmSettings } from '../src/chart/idm-settings';
import { drawIdm } from '../src/chart/idm-render';
import { IdmTask } from '../src/chart/idm-task';

test('Проекция отделяет pivot, бар BOS, подтверждение и получение', () => {
  const input = candles([...prices,14], 3000);
  expect(projectIdm({ ...input, asOf: 2999 }, p)).toEqual([]);
  expect(projectIdm({ ...input, bars: input.bars.slice(0,22) }, p)).toEqual([]);
  const [active] = projectIdm({ ...input, bars: input.bars.slice(0,23) }, p);
  expect(active).toMatchObject({ direction:'bullish', price:17, pivotTime:1260, bosTime:1320,
    confirmedAt:1380, availableAt:3000, endTime:null, endReasons:'' });
  expect(projectIdm(input, { ...p, maxAgeBars:1 })).toMatchObject([{ state:'taken', endTime:1380, endReasons:'run', structuralReasons:'run+CHoCH+max-age' }]);
});

test('Вход сохраняет перерыв и время снимка, отбрасывает открытую свечу', () => {
  const start = Date.parse('2026-12-10T10:00Z')/1000, later = start + 86400;
  const bars = candles([1,2,3]).bars.map((b,i) => ({ ...b, time:[start,later,later+60][i] }));
  const { input } = idmChartInput(bars,'SBER','1m',.01,'1',later+30);
  expect(input.bars).toHaveLength(1);
  expect(input.bars[0]).toMatchObject({ time:start, closeTime:start+60, availableAt:later+30 });
  expect(idmChartInput([bars[0],{ ...bars[1],time:start+10 }],'SBER','1m',.01,'1',later)).toMatchObject({ input:{bars:[]}, conflicts:[{begin:start, nextBegin:start+10}] });
});

test('Настройки валидируют сохранённый стиль и независимые параметры', () => {
  expect(normalizeIdmSettings({})).toMatchObject({ enabled:false, history:true, inactive:false, style:'dashed', parameters:{swingLeft:2,swingRight:4,internalLeft:1,internalRight:1,maxAgeBars:null} });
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
  expect(calls.filter(x=>x[0]==='fillText')).toEqual([]);
  calls.length=0;
  drawIdm(g,100,100,[{...l,state:'primary',endTime:null,endReasons:''}],defaultIdmSettings,()=>8,()=>10);
  expect(calls).toContainEqual(['lineTo',100,10]); expect(calls).toContainEqual(['fillText','IDM',11,7]);
  expect(() => checkIdmLevels([{ ...l, extra:{} } as any],1)).toThrow();
});

test('Sweep и истечение срока различимы при выключенных подписях, фильтры скрывают уровни', () => {
  const input = candles([...prices,19]);
  const bars = input.bars.map((b,i) => i === 23 ? {...b,low:16.5} : b);
  const swept = projectIdm({...input,bars},p), expired = projectIdm(input,{...p,maxAgeBars:1});
  expect(swept[0].endReasons).toBe('sweep'); expect(expired[0].structuralReasons).toBe('max-age');
  const calls: PropertyKey[] = [];
  const g = new Proxy({}, {get:(_,key) => () => calls.push(key)}) as CanvasRenderingContext2D;
  const draw = (levels: typeof swept, s = {...defaultIdmSettings,history:true}) =>
    drawIdm(g,100,100,levels,{...s,labels:false},t=>(t-1300)/2,v=>v);
  draw(swept); expect(calls).toContain('arc'); expect(calls).not.toContain('fillText');
  calls.length=0;
  draw(expired); expect(calls).not.toContain('stroke');
  draw(expired,{...defaultIdmSettings,inactive:true}); expect(calls).toContain('stroke'); expect(calls).not.toContain('rect'); expect(calls).not.toContain('arc');
  calls.length=0;
  draw(swept,{...defaultIdmSettings,history:false}); draw(expired,{...defaultIdmSettings,bullish:false});
  expect(calls).not.toContain('stroke');
});

test('заменённый IDM меняет цвет на баре снятия, цена и ID сохраняются', () => {
  const input = candles([...prices,23,20,19,22,21,26,10]);
  const before = projectIdm({...input,bars:input.bars.slice(0,-1)},p);
  const after = projectIdm(input,p);
  expect(before.map(l => l.state)).toEqual(['inactive','primary']);
  expect(after[0]).toMatchObject({id:before[0].id, price:before[0].price, state:'taken',
    structuralReasons:'replaced', structuralEnd:28*60, endTime:29*60, endReasons:'run'});
  const colors: string[] = [];
  const ctx = new Proxy({} as CanvasRenderingContext2D,{
    get: () => () => {}, set: (_,k,v) => { if (k === 'strokeStyle') colors.push(v); return true; }
  });
  const draw = (levels: typeof before) => drawIdm(ctx,100,100,levels,defaultIdmSettings,t=>t/60,v=>v);
  expect(draw(before)).toMatchObject({filtered:1, lines:[before[1].id]});
  expect(draw(after)).toMatchObject({filtered:0, markers:2, lines:after.map(l=>l.id)});
  expect(colors).toEqual([defaultIdmSettings.bullColor,defaultIdmSettings.historyColor,defaultIdmSettings.historyColor]);
  expect(drawIdm(ctx,10,10,after,defaultIdmSettings,t=>t/60,v=>v)).toMatchObject({outsideViewport:2,lines:[]});
});

test('IRUS: новый прогрев после свечи на границе сессии, без переноса через пропуск', () => {
  const times = ['2026-12-12T15:00Z','2026-12-12T16:00Z','2026-12-13T07:00Z','2026-12-13T08:00Z'].map(s=>Date.parse(s)/1000);
  const bars = candles([1,2,3,4]).bars.map((b,i)=>({...b,time:times[i]}));
  const {input,conflicts,archiveEnds} = idmChartInput(bars,'IRUS','1h',.01,'3',times[3]);
  expect(conflicts).toEqual([{begin:times[1],scheduledEnd:times[1],nextBegin:times[2]}]);
  expect(input.bars.map(b=>[b.time,b.closeTime])).toEqual([[times[0],times[1]], [times[2],times[3]]]);
  expect(archiveEnds).toEqual([1]);
});

test('палитра IDM: миграция отдельно по каждому цвету и версии', () => {
  const read = (versions: Record<string, object>) => readIdmSettings({ getItem(key) {
    const value = versions[key.split('.').at(-1)!];
    return value ? JSON.stringify(value) : null;
  } });
  const approved = { bullColor:'#36c8a5', bearColor:'#ef7083', historyColor:'#8b919c' };
  expect(read({})).toMatchObject(approved);
  const old = { bullColor:'#69CFA9', bearColor:'#e99d89', historyColor:'#9298a0', history:false };
  expect(read({v1:old})).toMatchObject({...approved,history:true});
  expect(read({v2:old})).toMatchObject({...approved,history:false});
  expect(read({v1:old,v2:{...old,bearColor:'#112233',historyColor:'#123456'}}))
    .toMatchObject({...approved,bearColor:'#112233',historyColor:'#123456',history:false});
  expect(read({v3:old,v2:{}})).toMatchObject(old);
});

test('независимые сегменты: сохраняются только локально снятые архивные уровни', () => {
  const history = [...prices,14];
  const input = candles([...history,...prices,...prices]);
  const first = history.length, second = first + prices.length;
  const expectedHistory = projectIdm({...input,bars:input.bars.slice(0,first)},p);
  const expectedCurrent = projectIdm({...input,bars:input.bars.slice(second)},p);
  expect(expectedHistory.map(l=>l.state)).toEqual(['taken']);
  expect(expectedCurrent.map(l=>l.state)).toEqual(['primary']);
  expect(projectIdm(input,p,[first,second])).toEqual([...expectedHistory,...expectedCurrent]);
  expect(projectIdm(input,p,[first,second,input.bars.length])).toEqual(expectedHistory);
  // Разрыв перед пробоем: цена следующего сегмента не может снять архивный IDM.
  expect(projectIdm(candles(history),p,[prices.length])).toEqual([]);
  expect(projectIdm(candles([...prices,19]),{...p,maxAgeBars:1},[prices.length+1])).toEqual([]);
  expect(()=>projectIdm(input,p,[first,first])).toThrow();
  expect(()=>projectIdm(input,p,[input.bars.length+1])).toThrow();
});

test('Единая подпись у начала IDM: run/sweep, основной, pan/zoom и выход якоря за экран', () => {
  const [level] = projectIdm(candles([...prices,14]), p);
  const calls: any[] = [], styles: Record<string, unknown> = {};
  const ctx = new Proxy({} as CanvasRenderingContext2D, {
    get: (_, key) => (...args: unknown[]) => calls.push([key, ...args]),
    set: (_, key, value) => { styles[String(key)] = value; return true; },
  });
  const settings = {...defaultIdmSettings, history:true, inactive:true};
  for (const state of ['primary', 'inactive', 'taken'] as const) {
    for (const reason of ['run', 'sweep'] as const) {
      const l = {...level, state, endReasons:reason};
      for (const [start, end, price] of [[10,80,40], [22,90,60], [-2,50,40]]) {
        calls.length = 0;
        const result = drawIdm(ctx,100,100,[l],settings,t=>t===l.bosTime ? start : end,()=>price,'labels');
        expect(calls.filter(c=>c[0]==='fillText')).toEqual(start < 0 ? [] :
          [['fillText',state==='taken' ? `IDM ${reason}` : 'IDM',start+3,price-3]]);
        expect(result.labels).toBe(start < 0 ? 0 : 1);
        expect(result.lines).toEqual([]);
        expect(result.markers).toBe(0);
        expect(calls.every(c=>['save','restore','setLineDash','fillText'].includes(c[0]))).toBe(true);
        expect(styles.font).toBe('10px system-ui');
        expect(styles.fillStyle).toBe(state==='taken' ? settings.historyColor : state==='inactive' ? settings.inactiveColor : settings.bullColor);
      }
    }
  }
  calls.length=0;
  drawIdm(ctx,100,100,[level],settings,t=>t===level.bosTime ? 10 : 80,()=>40,'lines');
  expect(calls).toContainEqual(['moveTo',10,40]);
  expect(calls).toContainEqual(['lineTo',80,40]);
  expect(calls.some(c=>c[0]==='fillText')).toBe(false);
  calls.length=0;
  drawIdm(ctx,100,100,[level],{...settings,labels:false},()=>10,()=>40,'labels');
  expect(calls.some(c=>c[0]==='fillText')).toBe(false);
  drawIdm(ctx,100,100,[level],{...settings,history:false},()=>10,()=>40,'labels');
  expect(calls.some(c=>c[0]==='fillText')).toBe(false);
});
