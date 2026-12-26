import { installTemplatePanel } from '../drawings/named-templates';
import { drawingTools } from '../drawings/model';
import type { Drawing, DrawingPoint, LineStyle } from '../drawings/model';
import { displayDateTimeLocal, displayDateTimeToUnix, displayTimezone, displayTimezoneTag } from '../chart/display-time';
import type { AuxiliaryEditCommand } from '../drawings/auxiliary-commands';
import { degrees } from '../drawings/degree';
import { isWave } from '../drawings/elliott';
import { fibonacciLevels, isFibonacci, parseLevels } from '../drawings/fibonacci';
import { installFibonacciEditor } from '../drawings/fibonacci-editor';
import { timeframes } from '../data/instruments';
import type { Appearance } from '../drawings/appearance';
import { readStyleTemplate, saveStyleTemplate } from '../drawings/style-templates';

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
  const check=(id:string)=>$<HTMLInputElement>(id);
  const select=(id:string)=>$<HTMLSelectElement>(id);
  const levelText=$<HTMLTextAreaElement>('workspace-fib-levels');
  const advancedStatus=$('workspace-advanced-status');
  const templateStatus=$('workspace-template-status');
  const resetTemplates = installTemplatePanel($('workspace-presets'),()=>scope?.valid() ? scope.line : undefined, settings=>{
    if (scope) applyAdvanced({kind:'named',expected:scope.line,settings});
  },line=>{
    const frames=timeframes.filter((_,i)=>frameChecks[i].checked);
    if (!frames.length) return;
    const style:LineStyle={color:color.value,width:Number(width.value),dash:dash.value as LineStyle['dash']};
    const appearance:Appearance={prices:check('workspace-appearance-prices').checked,fontSize:Number(select('workspace-appearance-font').value),
      textAlign:select('workspace-appearance-align').value as Appearance['textAlign'],frames:frames.length===timeframes.length?undefined:frames};
    const draft = {...line,style,appearance};
    if (isWave(line.type)) {
      draft.degree = degree.value === '' ? undefined : Number(degree.value);
      draft.connectingLines = check('workspace-wave-lines').checked;
    }
    if (line.type === 'trend-line') {
      draft.extendStart = check('workspace-extend-start').checked;
      draft.extendEnd = check('workspace-extend-end').checked;
    }
    return renderFib.forTemplate(draft,levelText.value);
  });
  const templateLoad=$<HTMLButtonElement>('workspace-template-load');
  $('workspace-template-save').onclick=()=>{
    const selected=scope;
    if(!selected||!selected.valid()||!styleDialog.open||selected.line.locked)return;
    const ok=saveStyleTemplate(selected.line.type,selected.line.style);
    templateStatus.textContent=ok?'Шаблон сохранён':'Не удалось сохранить шаблон';
    templateLoad.disabled=!readStyleTemplate(selected.line.type);
  };
  templateLoad.onclick=()=>{
    const selected=scope;
    if(!selected||!selected.valid()||!styleDialog.open||selected.line.locked)return;
    const style=readStyleTemplate(selected.line.type);
    if(!style){templateStatus.textContent='Шаблон недоступен';templateLoad.disabled=true;return;}
    applyAdvanced({kind:'template',expected:selected.line,style});
  };
  const degree=select('workspace-wave-degree');
  for(const [i,name] of degrees.entries())degree.add(new Option(name,String(i)));
  const frameChecks=timeframes.map(frame=>{
    const el=document.createElement('input');el.type='checkbox';el.value=frame;
    const label=document.createElement('label');label.append(el,frame);$('workspace-appearance-frames').append(label);return el;
  });
  function applyAdvanced(command:AuxiliaryEditCommand,allowLocked=false){
    const selected=scope;
    if(!selected||!selected.valid()||!styleDialog.open||(!allowLocked&&selected.line.locked))return;
    close(selected.pane);selected.commit(command);
  }
  const renderFib=installFibonacciEditor(options=>{
    if(scope)applyAdvanced({kind:'fibonacci',expected:scope.line,options});
  },'workspace-fib');
  $('workspace-lock').onclick=()=>{
    if(scope)applyAdvanced({kind:'lock',expected:scope.line,locked:!scope.line.locked},true);
  };
  $('workspace-appearance-save').onclick=()=>{
    if(!scope)return;
    const frames=timeframes.filter((_,i)=>frameChecks[i].checked);
    if(!frames.length){advancedStatus.textContent='Выберите хотя бы один таймфрейм.';return;}
    const appearance:Appearance={prices:check('workspace-appearance-prices').checked,fontSize:Number(select('workspace-appearance-font').value),
      textAlign:select('workspace-appearance-align').value as Appearance['textAlign'],frames:frames.length===timeframes.length?undefined:frames};
    applyAdvanced({kind:'appearance',expected:scope.line,appearance});
  };
  $('workspace-wave-save').onclick=()=>{
    if(scope)applyAdvanced({kind:'wave',expected:scope.line,degree:degree.value===''?undefined:Number(degree.value),
      connectingLines:check('workspace-wave-lines').checked});
  };
  $('workspace-extensions-save').onclick=()=>{
    if(scope)applyAdvanced({kind:'extension',expected:scope.line,extendStart:check('workspace-extend-start').checked,extendEnd:check('workspace-extend-end').checked});
  };
  $('workspace-fib-levels-save').onclick=()=>{
    if(!scope)return;
    const levels=parseLevels(levelText.value);
    if(!levels){advancedStatus.textContent='Укажите от 1 до 100 допустимых чисел.';return;}
    applyAdvanced({kind:'levels',expected:scope.line,levels});
  };
  $('workspace-fib-levels-default').onclick=()=>{
    if(scope)applyAdvanced({kind:'levels',expected:scope.line,levels:fibonacciLevels({...scope.line,levels:undefined})});
  };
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
    if(!selected||!selected.valid()||!styleDialog.open||selected.line.locked)return;
    const style:LineStyle={color:color.value,width:Number(width.value),dash:dash.value as LineStyle['dash']};
    close(selected.pane);
    selected.commit({kind:'style',expected:selected.line,style,label:label.value});
  };
  coordinateForm.onsubmit=event=>{
    event.preventDefault();
    const selected=scope;
    if(!selected||!selected.valid()||!coordinateDialog.open||selected.line.locked)return;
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
    if(!selected||!selected.valid()||selected.line.type==='brush'||selected.line.locked)return;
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
      const line=value.line,locked=line.locked;
      const advanced=$('workspace-advanced-settings');
      for(const item of styleForm.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLButtonElement|HTMLTextAreaElement>('input,select,button,textarea'))item.disabled=locked;
      $('workspace-lock').textContent=locked?'Разблокировать':'Заблокировать';
      $<HTMLButtonElement>('workspace-lock').disabled=false;
      $('workspace-style-coordinates').hidden=line.type==='brush';
      $('workspace-extensions-settings').hidden=line.type!=='trend-line';
      check('workspace-extend-start').checked=!!line.extendStart;
      check('workspace-extend-end').checked=!!line.extendEnd;
      $('workspace-wave-settings').hidden=!isWave(line.type);
      degree.value=line.degree===undefined||line.degree<0?'':String(line.degree);
      check('workspace-wave-lines').checked=line.connectingLines!==false;
      const a=line.appearance;
      check('workspace-appearance-prices').checked=!!a?.prices;
      select('workspace-appearance-font').value=String(a?.fontSize??12);
      select('workspace-appearance-align').value=a?.textAlign??'start';
      frameChecks.forEach((el,i)=>{el.checked=a?.frames?.includes(timeframes[i])??true;});
      $('workspace-fib-settings').hidden=!isFibonacci(line);
      levelText.value=isFibonacci(line)?fibonacciLevels(line).join('\n'):'';
      advancedStatus.textContent='';
      templateStatus.textContent='';
      resetTemplates();
      templateLoad.disabled=locked||!readStyleTemplate(line.type);
      for(const details of advanced.querySelectorAll('details'))details.open=false;
      renderFib(line);
      styleDialog.showModal();
      styleForm.scrollTop = 0;
    }
  };
}
