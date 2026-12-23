import {describe,expect,test} from 'bun:test';
import {scanFixedRadius} from '../src/gorynych/scan-fixed-radius';
import {evaluateHistoricalZones,evaluateConfirmedHistoricalZones,summarizeHistoricalZones,wilsonTouchInterval} from '../src/gorynych/zone-audit';

const highs=[5,10,7,6,7,9,8,7,8,7,6,5,4,3,2];
const lows =[4, 8,5,1,5,7,6,5,6,5,4,3,2,1,0];
const bars=highs.map((high,i)=>({time:i+1,high,low:lows[i]}));
describe('Горыныч: причинный аудит зон',()=>{
 test('До подтверждения C модель не допускается к проверке',()=>{
  const rows=evaluateHistoricalZones(bars,1);
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every(r=>r.firstTouchIndex===null||r.firstTouchIndex>=r.decisionIndex)).toBe(true);
  expect(rows.filter(r=>r.exclusionReason==='window-before-confirmation').every(r=>!r.eligible)).toBe(true);
 });
 test('Обрезанная история не становится неудачей',()=>{
  const rows=evaluateHistoricalZones(bars.slice(0,7),1);
  expect(rows.every(r=>r.firstTouchIndex===null)).toBe(true);
  expect(rows.every(r=>!r.eligible)).toBe(true);
 });
 test('Частично прошедшее до подтверждения окно не считается полноценным наблюдением',()=>{
  const rows=evaluateHistoricalZones(bars,1);
  const partial=rows.filter(r=>r.exclusionReason==='window-start-before-confirmation');
  expect(partial.every(r=>!r.eligible&&r.firstTouchIndex===null)).toBe(true);
  // Конкретная искусственная история не обязана содержать частичное окно.
 });
 test('Сводка не делит на ноль и исключает неполные окна',()=>{
  const rows=evaluateHistoricalZones(bars.slice(0,7),1);
  expect(summarizeHistoricalZones(rows).map(r=>r.rate)).toEqual([null,null,null]);
 });
 test('Общие границы временных окон не учитываются дважды',()=>{
  const rows=evaluateHistoricalZones(bars,1);
  for(const id of new Set(rows.map(r=>r.modelId))){
   const model=rows.filter(r=>r.modelId===id);
   expect(model).toHaveLength(3);
   expect(model[0].toIndex).toBeLessThan(model[1].fromIndex);
   expect(model[1].toIndex).toBeLessThan(model[2].fromIndex);
  }
 });
 test('Неправильный OHLC и дубли времени отклоняются',()=>{
  expect(()=>evaluateHistoricalZones([{time:1,high:1,low:2}])).toThrow();
  expect(()=>evaluateHistoricalZones([{time:1,high:2,low:1},{time:1,high:3,low:2}])).toThrow();
 });
 test('Статистика касаний ограничена числом допустимых наблюдений',()=>{
  const summary=summarizeHistoricalZones(evaluateHistoricalZones(bars,1));
  for(const row of summary){
   expect(row.reached).toBeLessThanOrEqual(row.eligible);
   expect(row.total).toBe(row.eligible+row.excluded);
   expect(row.missed+row.reached).toBe(row.eligible);
   expect(row.excluded).toBe(row.excludedBeforeConfirmation+row.excludedPartialWindow+row.excludedIncompleteHistory);
   if(row.rate!==null){expect(row.rate).toBeGreaterThanOrEqual(0);expect(row.rate).toBeLessThanOrEqual(1);}
  }
 });
});

describe('Горыныч: независимый эталонный ABC без подбора pivot',()=>{
 const history=Array.from({length:45},(_,i)=>({time:i+1,
  high:i===0?110:i===20?105:102,low:i===10?90:98}));
 const model={
  id:'manual-abc',anchors:{a:{index:0,price:110},b:{index:10,price:90},
   c:{index:20,price:105},direction:'bearish' as const},
  confirmedIndex:21,firstDecisionIndex:22,availableAt:22
 };
 test('Достижение зоны 1 и 2, отсутствие касания зоны 3',()=>{
  const fixture=history.map(b=>({...b}));
  fixture[25]={time:26,high:100,low:80};
  fixture[28]={time:29,high:100,low:86};
  const rows=evaluateConfirmedHistoricalZones(fixture,[model]);
  expect(rows.map(r=>[r.fromIndex,r.toIndex])).toEqual([[24,26],[27,29],[30,36]]);
  expect(rows.map(r=>r.firstTouchIndex)).toEqual([25,28,null]);
  expect(rows.every(r=>r.eligible)).toBe(true);
  expect(summarizeHistoricalZones(rows).map(r=>r.rate)).toEqual([1,1,0]);
 });
 test('Касание до подтверждения не записывается как результат',()=>{
  const late={...model,confirmedIndex:25,firstDecisionIndex:26};
  const earlyTouch=history.map(b=>({...b}));
  earlyTouch[24]={time:25,high:100,low:80};
  const rows=evaluateConfirmedHistoricalZones(earlyTouch,[late]);
  expect(rows[0].eligible).toBe(false);
  expect(rows[0].exclusionReason).toBe('window-start-before-confirmation');
  expect(rows[0].firstTouchIndex).toBeNull();
  expect(summarizeHistoricalZones(rows)[0].eligible).toBe(0);
  expect(summarizeHistoricalZones(rows)[0].excludedPartialWindow).toBe(1);
 });
 test('Недопустимые ручные ABC и преждевременная доступность отклоняются',()=>{
  expect(()=>evaluateConfirmedHistoricalZones(history,[{...model,anchors:{...model.anchors,c:{index:20,price:120}}}])).toThrow();
  expect(()=>evaluateConfirmedHistoricalZones(history,[{...model,confirmedIndex:19,firstDecisionIndex:20}])).toThrow();
  expect(()=>evaluateConfirmedHistoricalZones(history,[{...model,availableAt:1000}])).toThrow();
 });
 test('Нельзя проверять ABC с несуществующим индексом подтверждения',()=>{
  expect(()=>evaluateConfirmedHistoricalZones(history,[{...model,confirmedIndex:99,firstDecisionIndex:100}])).toThrow();
 });
});

describe('Горыныч: отсутствие перерисовки подтверждённых моделей',()=>{
 test('При добавлении закрытых свечей старые ABC сохраняют идентификатор и геометрию',()=>{
  const highs=[5,10,7,6,7,9,8,7,8,7,6,5,4,3,2,3,4,5,6,7];
  const lows =[4, 8,5,1,5,7,6,5,6,5,4,3,2,1,0,1,2,3,4,5];
  const history=highs.map((high,i)=>({time:i+1,high,low:lows[i]}));
  let previously=new Map<string,string>();
  let confirmedSeen=0;
  for(let n=3;n<=history.length;n++){
   const models=scanFixedRadius(history.slice(0,n).map((b,index)=>({
    ...b,index,closed:true as const,availableAt:b.time
   })),1).patterns;
   const current=new Map(models.map(m=>[m.id,JSON.stringify(m)]));
   confirmedSeen+=models.length;
   for(const [id,value] of previously)expect(current.get(id)).toBe(value);
   previously=current;
  }
  expect(confirmedSeen).toBeGreaterThan(0);
 });
});

describe('Горыныч: неопределённость доли касаний',()=>{
 test('Пустая выборка не получает вымышленную вероятность',()=>{
  expect(wilsonTouchInterval(0,0)).toBeNull();
  expect(summarizeHistoricalZones([]).every(r=>r.touchInterval95===null)).toBe(true);
 });
 test('95% Wilson для 0/10, 5/10 и 10/10',()=>{
  const a=wilsonTouchInterval(0,10)!;
  const b=wilsonTouchInterval(5,10)!;
  const c=wilsonTouchInterval(10,10)!;
  expect(a[0]).toBe(0);
  expect(a[1]).toBeCloseTo(0.27753,4);
  expect(b[0]).toBeCloseTo(0.23659,4);
  expect(b[1]).toBeCloseTo(0.76341,4);
  expect(c[0]).toBeCloseTo(0.72247,4);
  expect(c[1]).toBe(1);
 });
 test('Некорректные счётчики отклоняются',()=>{
  expect(()=>wilsonTouchInterval(2,1)).toThrow();
  expect(()=>wilsonTouchInterval(-1,10)).toThrow();
  expect(()=>wilsonTouchInterval(0,1.5)).toThrow();
 });
});

describe('Горыныч: зеркальная проверка бычьих зон',()=>{
 test('Отражение цен сохраняет индексы и касания, но меняет направление',()=>{
  const bearish=Array.from({length:45},(_,i)=>({
   time:i+1,high:i===0?110:i===20?105:102,low:i===10?90:98
  }));
  bearish[25]={time:26,high:100,low:80};
  bearish[28]={time:29,high:100,low:86};
  const bullish=bearish.map(b=>({time:b.time,high:200-b.low,low:200-b.high}));
  const bearModel={
   id:'bear',anchors:{a:{index:0,price:110},b:{index:10,price:90},
    c:{index:20,price:105},direction:'bearish' as const},
   confirmedIndex:21,firstDecisionIndex:22,availableAt:22
  };
  const bullModel={...bearModel,id:'bull',anchors:{
   a:{index:0,price:90},b:{index:10,price:110},
   c:{index:20,price:95},direction:'bullish' as const
  }};
  const a=evaluateConfirmedHistoricalZones(bearish,[bearModel]);
  const b=evaluateConfirmedHistoricalZones(bullish,[bullModel]);
  expect(a.map(x=>x.firstTouchIndex)).toEqual([25,28,null]);
  expect(b.map(x=>x.firstTouchIndex)).toEqual(a.map(x=>x.firstTouchIndex));
  expect(b.map(x=>[x.fromIndex,x.toIndex])).toEqual(a.map(x=>[x.fromIndex,x.toIndex]));
  for(let i=0;i<3;i++){
   expect(b[i].lower).toBeCloseTo(200-a[i].upper,8);
   expect(b[i].upper).toBeCloseTo(200-a[i].lower,8);
   expect(b[i].direction).toBe('bullish');
  }
 });
});
