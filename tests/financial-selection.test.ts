import {expect,test} from 'bun:test';
import {resolveFinancialSelection,isPromotableLine,matchesPromotableLine} from '../src/drawings/financial-selection';
import {createDrawing} from '../src/drawings/model';
import type {InfoLineDrawing} from '../src/drawings/model';
import type {PositionRecord} from '../src/position-engine/index';
import type {TradeJournalEntry} from '../src/storage/position-portfolio';
const position={id:'p1',ticker:'SBER',status:'open',openLots:2,drawingId:'financial-position:p1'} as PositionRecord;
const slice={id:'s1',ticker:'SBER',positionId:'p1',drawingId:'financial-slice:s1'} as TradeJournalEntry;
const points=[{time:100,price:20},{time:200,price:25}];
const line:InfoLineDrawing={...createDrawing('info-line',points),id:'financial-position:p1',positionLink:{
  positionId:'p1',role:'active',projectionOwner:'portfolio',direction:'long',lots:2,entryPrice:20,entryFeeAllocated:0}};
const closed:InfoLineDrawing={...line,id:'financial-slice:s1',locked:true,positionLink:{...line.positionLink!,role:'closed_slice'}};
test('select the exact current portfolio record or journal slice',()=>{
  expect(resolveFinancialSelection('SBER',line,[position],[slice])).toEqual({kind:'position',id:'p1'});
  expect(resolveFinancialSelection('SBER',closed,[position],[slice])).toEqual({kind:'journal',id:'s1'});
  expect(resolveFinancialSelection('GAZP',line,[position],[slice])).toBeUndefined();
  expect(resolveFinancialSelection('SBER',{...line,id:'wrong'},[position],[slice])).toBeUndefined();
  expect(resolveFinancialSelection('SBER',{...closed,id:'wrong'},[position],[slice])).toBeUndefined();
  expect(resolveFinancialSelection('SBER',line,[{...position,openLots:0,status:'closed'}],[slice])).toBeUndefined();
  expect(resolveFinancialSelection('SBER',line,[{...position,drawingVisibility:'hidden'}],[slice])).toBeUndefined();
  expect(resolveFinancialSelection('SBER',line,[],[slice])).toBeUndefined();
  expect(resolveFinancialSelection('SBER',closed,[position],[])).toBeUndefined();
  expect(resolveFinancialSelection('SBER',{...line,positionLink:{...line.positionLink!,projectionOwner:undefined}},[position],[slice])).toBeUndefined();
});

test('promotion requires the exact current unlocked unlinked data line',()=>{
  const ordinary=createDrawing('info-line',points);
  expect(isPromotableLine(ordinary)).toBe(true);
  expect(matchesPromotableLine({...ordinary},ordinary)).toBe(true);
  expect(matchesPromotableLine(undefined,ordinary)).toBe(false);
  expect(matchesPromotableLine({...ordinary,locked:true},ordinary)).toBe(false);
  expect(matchesPromotableLine({...ordinary,points:[points[0],{time:300,price:25}]},ordinary)).toBe(false);
  expect(matchesPromotableLine({...ordinary,positionLink:line.positionLink},ordinary)).toBe(false);
  expect(isPromotableLine(line)).toBe(false);
  expect(isPromotableLine(createDrawing('trend-line',points))).toBe(false);
});
