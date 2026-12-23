import {describe,expect,test} from 'bun:test';
import {auditHistoricalOHLCV,requireAuditedOHLCV} from '../src/gorynych/historical-data-audit';
const bar=(index:number,time:number)=>({index,time,open:10,high:12,low:9,close:11,volume:0,closed:true});
describe('Горыныч: аудит исторических OHLCV',()=>{
 test('Корректные закрытые свечи с нулевым объёмом допускаются',()=>{
  const x=[bar(0,100),bar(1,200)];
  expect(auditHistoricalOHLCV(x)).toEqual({valid:true,issues:[],candleCount:2});
  expect(requireAuditedOHLCV(x)).toBe(x);
 });
 test('Перерывы между торговыми сессиями не объявляются повреждением',()=>{
  expect(auditHistoricalOHLCV([bar(0,100),bar(1,100000)]) .valid).toBe(true);
 });
 test('Ошибки OHLC, отрицательный объём и незакрытые свечи обнаруживаются',()=>{
  const x=[{...bar(0,100),close:13,volume:-1,closed:false}];
  const codes=auditHistoricalOHLCV(x).issues.map(i=>i.code);
  expect(codes).toContain('invalid-ohlc');
  expect(codes).toContain('invalid-volume');
  expect(codes).toContain('unclosed');
  expect(()=>requireAuditedOHLCV(x)).toThrow();
 });
 test('Дубли времени, обратный порядок и NaN отвергаются',()=>{
  const x=[bar(0,100),{...bar(0,100),high:NaN}];
  const codes=auditHistoricalOHLCV(x).issues.map(i=>i.code);
  expect(codes).toContain('invalid-number');
  expect(codes).toContain('non-monotonic-index');
  expect(codes).toContain('non-monotonic-time');
 });
 test('Пустой набор не запускает исследование',()=>{
  expect(()=>requireAuditedOHLCV([])).toThrow();
 });
});
