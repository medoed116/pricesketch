import type { IChartApi } from 'lightweight-charts';
import { displayTimezones,displayTimezone,displayFormatters,onDisplayTimezoneChange,setDisplayTimezone } from './display-time';
export function installDisplayTimezone(chart:IChartApi){
 const host=document.querySelector('#chart-types');
 const label=document.createElement('label');label.className='display-timezone';label.textContent='Часовой пояс графика';
 const select=document.createElement('select');select.id='display-timezone';select.setAttribute('aria-label','Часовой пояс графика');
 for(const dynamic of [false,true]){const group=document.createElement('optgroup');group.label=dynamic?'Динамические IANA · автоматический DST':'Фиксированные UTC · без DST';for(const z of displayTimezones.filter(z=>z.dynamic===dynamic)){const option=document.createElement('option');option.value=z.id;option.textContent=z.label;group.append(option);}select.append(group);}
 const status=document.createElement('output');status.setAttribute('role','status');label.append(select,status);const footer=host?.querySelector('.dialog-bottom-heading');
 if(footer)host?.insertBefore(label,footer);else host?.append(label);
 function apply(){select.value=displayTimezone();const f=displayFormatters(displayTimezone());chart.applyOptions({localization:{timeFormatter:f.crosshair},timeScale:{tickMarkFormatter:f.tick}});}
 select.onchange=()=>{try{setDisplayTimezone(select.value);status.textContent='Только отображение времени';}catch(e){select.value=displayTimezone();status.textContent=String(e);}};
 apply();return onDisplayTimezoneChange(apply);
}
