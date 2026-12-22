import {expect,test} from 'bun:test';
import {resolveFinancialSelection,isPromotableLine,matchesPromotableLine,isEditablePortfolioLine,matchesEditablePortfolioLine,financialEndEdit} from '../src/drawings/financial-selection';
import {createDrawing,normaliseDrawingExtras} from '../src/drawings/model';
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

test('active financial handle editing preserves identity and protects slices and locked lines',()=>{
  expect(isEditablePortfolioLine(line)).toBe(true);
  expect(isEditablePortfolioLine(closed)).toBe(false);
  expect(isEditablePortfolioLine({...line,locked:true})).toBe(false);
  expect(matchesEditablePortfolioLine({...line},line)).toBe(true);
  expect(matchesEditablePortfolioLine({...line,points:[points[0],{time:300,price:30}]},line)).toBe(false);
  const following={...line,positionLink:{...line.positionLink!,autoFollow:true}};
  const end={time:400,price:27};
  const edited=financialEndEdit(following,end)!;
  expect(edited).toEqual({...following,points:[points[0],end],positionLink:{...following.positionLink,autoFollow:false}});
  expect(following.points).toEqual(points);
  expect(following.positionLink.autoFollow).toBe(true);
  expect(financialEndEdit(closed,end)).toBeUndefined();
  expect(financialEndEdit({...line,locked:true},end)).toBeUndefined();
  expect(financialEndEdit(line,{time:NaN,price:27})).toBeUndefined();
  expect(financialEndEdit(line,points[0])).toBeUndefined();
});

test('financial stale check compares the persisted representation and rejects real changes',()=>{
  const current:InfoLineDrawing={...line,positionLink:{...line.positionLink!,initialLots:2,autoFollow:false}};
  const stored=normaliseDrawingExtras(current);
  expect(matchesEditablePortfolioLine(current,stored)).toBe(true);
  expect(matchesEditablePortfolioLine(current,{...stored,points:[{time:101,price:20},points[1]]})).toBe(false);
  expect(matchesEditablePortfolioLine(current,{...stored,positionLink:{...(stored as InfoLineDrawing).positionLink!,lots:3}})).toBe(false);
  expect(matchesEditablePortfolioLine(current,{...stored,style:{...stored.style,color:'#000000'}})).toBe(false);
  const invalid={...current,positionLink:{...current.positionLink!,entryPrice:NaN}};
  expect(matchesEditablePortfolioLine(invalid,invalid)).toBe(false);
});
