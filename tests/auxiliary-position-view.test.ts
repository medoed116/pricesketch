import {expect,test} from 'bun:test';
import {projectAuxiliaryDrawings,auxiliaryAverageEntries,isFinancialDrawing} from '../src/drawings/auxiliary-position-view';
import {createDrawing,emptyDocument} from '../src/drawings/model';
import {applyAuxiliaryEdit} from '../src/drawings/auxiliary-commands';
import type {InfoLineDrawing} from '../src/drawings/model';
const bars=Array.from({length:5},(_,i)=>({time:1700000000+i*300,open:100+i,high:102+i,low:99+i,close:101+i,volume:1}));
const active:InfoLineDrawing={...createDrawing('info-line',[{time:bars[0].time,price:100},{time:bars[1].time,price:101}]),
  positionLink:{positionId:'synthetic-position',role:'active',direction:'long',lots:2,entryPrice:100,entryFeeAllocated:1,
    pointValue:1,autoFollow:true,followOffsetBars:1}};
const closed:InfoLineDrawing={...createDrawing('info-line',[active.points[0],{time:bars[2].time,price:103}]),locked:true,
  positionLink:{...active.positionLink!,role:'closed_slice',lots:1,exitPrice:103,exitFee:0,netPnL:2,grossPnL:3}};
const long=createDrawing('long-position',[active.points[0],{time:bars[3].time,price:110},{time:bars[3].time,price:95}]);
const trend=createDrawing('trend-line',active.points);
const lines=[active,closed,long,trend];
const shown={drawings:false,positions:false};
test('financial projection follows each pane candles without mutating the source or closed slices',()=>{
  const before=JSON.stringify(lines);
  const first=projectAuxiliaryDrawings(lines,bars,'5m',shown);
  const second=projectAuxiliaryDrawings(lines,bars.slice(0,3),'5m',shown);
  expect(first[0].points[1]).toEqual({time:bars[3].time,price:bars[4].close});
  expect(second[0].points[1]).toEqual({time:bars[1].time,price:bars[2].close});
  expect(first[1]).toBe(closed);
  expect(first.filter(isFinancialDrawing)).toHaveLength(3);
  expect(JSON.stringify(lines)).toBe(before);
  expect(projectAuxiliaryDrawings(lines,bars,'5m',{drawings:true,positions:false})).toEqual([long]);
  expect(projectAuxiliaryDrawings(lines,bars,'5m',{drawings:false,positions:true}).map(x=>x.id)).toEqual([active.id,closed.id,trend.id]);
  expect(projectAuxiliaryDrawings([{...active,appearance:{frames:['1h']}}],bars,'5m',shown)).toEqual([]);
  expect(projectAuxiliaryDrawings(lines,[],'5m',shown)).toEqual([]);
});
test('average entries use one source document and actual pane close, never a second portfolio',()=>{
  const before=JSON.stringify(lines);
  const first=auxiliaryAverageEntries(lines,bars,true,1,1);
  const second=auxiliaryAverageEntries(lines,bars.slice(0,3),true,1,1);
  expect(first).toHaveLength(1);
  expect(first[0]).toMatchObject({direction:'long',lots:2,averageEntryPrice:100,currentNotional:210});
  expect(first[0].netPnL).toBeGreaterThan(second[0].netPnL);
  expect(auxiliaryAverageEntries(lines,bars,false,1,1)).toEqual([]);
  expect(auxiliaryAverageEntries(lines,[],true,1,1)).toEqual([]);
  const missing={...active,positionLink:{...active.positionLink!,pointValue:undefined}};
  expect(auxiliaryAverageEntries([missing],bars,true)).toEqual([]);
  expect(JSON.stringify(lines)).toBe(before);
  const doc={...emptyDocument,lines};
  for(const expected of [active,closed])expect(applyAuxiliaryEdit(doc,{kind:'delete',expected})).toBeUndefined();
  expect(applyAuxiliaryEdit(doc,{kind:'delete',expected:long})?.lines).toEqual([active,closed,trend]);
  expect(applyAuxiliaryEdit({...doc,undo:[[trend]]},{kind:'undo'})).toBeUndefined();
});
