import {describe,expect,test} from 'bun:test';
import {evaluateHistoricalZones,summarizeHistoricalZones} from '../src/gorynych/zone-audit';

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
