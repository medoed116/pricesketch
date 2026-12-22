import type { DrawingTool, LineStyle } from './model';

// Preserve the existing A key and schema. Only style fields are ever stored.
const key=(tool:DrawingTool)=>'replicatw.drawing-template.'+tool;
export function decodeStyleTemplate(value:unknown):LineStyle|undefined {
  if(!value||typeof value!=='object'||Array.isArray(value))return undefined;
  const {color,width,dash}=value as Partial<LineStyle>;
  if(typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color)||typeof width!=='number'||![1,2,3,4,5].includes(width)
    ||(dash!=='solid'&&dash!=='dotted'&&dash!=='dashed'))return undefined;
  return {color,width,dash};
}
type TemplateStorage=Pick<Storage,'getItem'|'setItem'>;
export function readStyleTemplate(tool:DrawingTool,storage?:TemplateStorage):LineStyle|undefined {
  try{return decodeStyleTemplate(JSON.parse((storage??localStorage).getItem(key(tool))??'null'));}catch{return undefined;}
}
export function saveStyleTemplate(tool:DrawingTool,value:LineStyle,storage?:TemplateStorage):boolean {
  const style=decodeStyleTemplate(value);
  if(!style)return false;
  try{(storage??localStorage).setItem(key(tool),JSON.stringify(style));return true;}catch{return false;}
}
