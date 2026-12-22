import { drawingTools } from '../drawings/model';
import type { Drawing, DrawingPoint, LineStyle } from '../drawings/model';
import { displayDateTimeLocal, displayDateTimeToUnix, displayTimezone, displayTimezoneTag } from '../chart/display-time';
import type { AuxiliaryEditCommand } from '../drawings/auxiliary-commands';

type Scope = {pane:string; line:Drawing; valid:()=>boolean; commit:(command:AuxiliaryEditCommand)=>void;
  points:(points:DrawingPoint[])=>DrawingPoint[]|undefined};

/** One scoped modal at a time. Opening/canceling does not mutate the owner document. */
export function installAuxiliaryDrawingSettings() {
  const $=<T extends HTMLElement>(id:string)=>document.getElementById(id)! as T;
  const styleDialog=$<HTMLDialogElement>('workspace-style-dialog');
  const coordinateDialog=$<HTMLDialogElement>('workspace-coordinates-dialog');
  const styleForm=$<HTMLFormElement>('workspace-style-form');
  const coordinateForm=$<HTMLFormElement>('workspace-coordinates-form');
  const color=$<HTMLInputElement>('workspace-style-color');
  const width=$<HTMLSelectElement>('workspace-style-width');
  const dash=$<HTMLSelectElement>('workspace-style-dash');
  const label=$<HTMLInputElement>('workspace-style-label');
  const fields=$('workspace-coordinate-fields');
  const status=$('workspace-coordinate-status');
  let scope:Scope|undefined;
  let coordinateZone=displayTimezone();
  let originals: {time:string;price:string}[]=[];
  function close(pane:string) {
    if(scope?.pane!==pane)return;
    scope=undefined;
    if(styleDialog.open)styleDialog.close();
    if(coordinateDialog.open)coordinateDialog.close();
  }
  for(const dialog of [styleDialog,coordinateDialog])dialog.addEventListener('close',()=>{
    if(!styleDialog.open&&!coordinateDialog.open)scope=undefined;
  });
  styleForm.onsubmit=event=>{
    event.preventDefault();
    const selected=scope;
    if(!selected||!selected.valid()||!styleDialog.open)return;
    const style:LineStyle={color:color.value,width:Number(width.value),dash:dash.value as LineStyle['dash']};
    close(selected.pane);
    selected.commit({kind:'style',expected:selected.line,style,label:label.value});
  };
  coordinateForm.onsubmit=event=>{
    event.preventDefault();
    const selected=scope;
    if(!selected||!selected.valid()||!coordinateDialog.open)return;
    try{
      if(displayTimezone()!==coordinateZone)throw Error('Часовой пояс изменился. Откройте координаты заново.');
      const points=Array.from(fields.querySelectorAll('fieldset'),(row,i)=>{
        const time=row.querySelector<HTMLInputElement>('input[type=datetime-local]')!.value;
        const price=row.querySelector<HTMLInputElement>('input[type=number]')!.value;
        // Preserve unedited values, including fractional prices and times.
        return {time:time===originals[i].time?selected.line.points[i].time:displayDateTimeToUnix(time,coordinateZone),
          price:price===originals[i].price?selected.line.points[i].price:Number(price)};
      });
      if(!points.every(p=>Number.isFinite(p.time)&&Number.isFinite(p.price)))throw Error('Проверьте координаты.');
      const validated=selected.points(points);
      if(!validated)throw Error('Некорректные опорные точки.');
      close(selected.pane);
      selected.commit({kind:'move',expected:selected.line,points:validated});
    }catch(error){status.textContent=error instanceof Error?error.message:'Проверьте координаты.';}
  };
  $('workspace-style-coordinates').onclick=()=>{
    const selected=scope;
    if(!selected||!selected.valid()||selected.line.type==='brush')return;
    coordinateZone=displayTimezone();
    fields.replaceChildren();status.textContent='';originals=[];
    $('workspace-coordinates-title').textContent=drawingTools[selected.line.type]+' · Координаты';
    for(const [i,p] of selected.line.points.entries()){
      const row=document.createElement('fieldset');
      row.innerHTML='<legend></legend><label>Дата и время <small></small><input type="datetime-local" step="1" required></label><label>Цена<input type="number" step="any" inputmode="decimal" required></label>';
      row.querySelector('legend')!.textContent='Точка '+(i+1);
      row.querySelector('small')!.textContent=displayTimezoneTag();
      const time=row.querySelector<HTMLInputElement>('input[type=datetime-local]')!;
      const price=row.querySelector<HTMLInputElement>('input[type=number]')!;
      time.value=displayDateTimeLocal(p.time,true);price.value=String(p.price);
      originals.push({time:time.value,price:price.value});fields.append(row);
    }
    styleDialog.close();coordinateDialog.showModal();
  };
  return {
    close,
    open(value:Scope){
      if(styleDialog.open||coordinateDialog.open||!value.valid())return;
      scope=value;
      $('workspace-style-title').textContent=drawingTools[value.line.type]+' · Настройки';
      color.value=value.line.style.color;width.value=String(value.line.style.width);
      dash.value=value.line.style.dash;label.value=value.line.label??'';
      $('workspace-style-coordinates').hidden=value.line.type==='brush';
      styleDialog.showModal();
    }
  };
}
