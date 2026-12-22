import {expect,test} from 'bun:test';
import {decodeStyleTemplate,readStyleTemplate,saveStyleTemplate} from '../src/drawings/style-templates';
import {applyAuxiliaryEdit} from '../src/drawings/auxiliary-commands';
import {createDrawing,emptyDocument} from '../src/drawings/model';

const style={color:'#123456',width:3,dash:'dashed'} as const;
test('shared template store retains legacy keys and discards non-style fields',()=>{
  const entries=new Map<string,string>();
  const store={getItem:(k:string)=>entries.get(k)??null,setItem:(k:string,v:string)=>{entries.set(k,v);}};
  entries.set('replicatw.drawing-template.trend-line',JSON.stringify({...style,label:'private',points:[{time:1,price:100}]}));
  expect(readStyleTemplate('trend-line',store)).toEqual(style);
  expect(readStyleTemplate('rectangle',store)).toBeUndefined();
  expect(saveStyleTemplate('trend-line',{...style,color:'#654321'},store)).toBe(true);
  expect(JSON.parse(entries.get('replicatw.drawing-template.trend-line')!)).toEqual({...style,color:'#654321'});
  expect(saveStyleTemplate('trend-line',{...style,width:9},store)).toBe(false);
  expect(decodeStyleTemplate({...style,color:123456})).toBeUndefined();
  entries.set('replicatw.drawing-template.rectangle','{');
  expect(readStyleTemplate('rectangle',store)).toBeUndefined();
  const blocked={getItem:()=>{throw Error('blocked');},setItem:()=>{throw Error('blocked');}};
  expect(readStyleTemplate('trend-line',blocked)).toBeUndefined();
  expect(saveStyleTemplate('trend-line',style,blocked)).toBe(false);
});
test('applying a style template changes only style and is reversible',()=>{
  const line={...createDrawing('fib-retracement',[{time:100,price:10},{time:200,price:20}]),label:'keep',levels:[0,.5,1]};
  const before={...emptyDocument,lines:[line]};
  const after=applyAuxiliaryEdit(before,{kind:'template',expected:line,style})!;
  expect(after.lines[0]).toEqual({...line,style});
  expect(applyAuxiliaryEdit(after,{kind:'undo'})?.lines).toEqual(before.lines);
  expect(applyAuxiliaryEdit(after,{kind:'template',expected:line,style})).toBeUndefined();
  const locked={...line,locked:true};
  expect(applyAuxiliaryEdit({...before,lines:[locked]},{kind:'template',expected:locked,style})).toBeUndefined();
});
