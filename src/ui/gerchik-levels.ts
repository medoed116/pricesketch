import { BreakoutStrategy,FalseBreakoutStrategy } from '../chart/breakout-strategy';
import { installGerchikHistory } from './gerchik-history';
import { BounceStrategy } from '../chart/bounce-strategy';
import type { mountChart, ChartMarketState } from '../chart/candlesticks';
import { LevelEngine } from '../chart/level-engine';
import { candleStart } from '../data/aggregate';
import { findInstrument } from '../data/instruments';
import { loadMarketPage } from '../data/market';
import { priceStep } from '../drawings/price-labels';
import {gerchikDefaults,gerchikParameters,type GerchikOptions} from '../chart/gerchik-options';

export function installLevels(chart: ReturnType<typeof mountChart>) {
  const prefsKey='pricesketch.gerchik.author-options';
  let options=gerchikParameters();
  try{options=gerchikParameters(JSON.parse(localStorage.getItem(prefsKey)??'{}'));}catch{/* Сохраняем defaults при ошибке. */}
  const names:Record<keyof GerchikOptions,string>={minTouches:'Минимум касаний D1',toleranceFraction:'Допуск уровня / диапазон D1',stopFraction:'Стоп / диапазон D1',minRR:'Минимальный R:R',maxPassedPercent:'Пробой: максимум пройденного диапазона %',baseWidthFraction:'Пробой: ширина базы / диапазон D1',bodyFraction:'Пробой: минимум тела / свеча',falseBreakTicks:'Ложный пробой: минимум тиков',buyColor:'Цвет Long',sellColor:'Цвет Short',levelColor:'Цвет уровней'};
  const form=document.getElementById('gerchik-author-options')!;
  for(const name of Object.keys(gerchikDefaults) as (keyof GerchikOptions)[]){const label=document.createElement('label'),input=document.createElement('input');label.textContent=names[name];input.name=name;input.value=String(options[name]);input.type=name.endsWith('Color')?'color':'number';input.step=name==='minTouches'?'1':'.01';input.min='0';label.append(input);form.append(label);}
  const falseBreak=document.querySelector<HTMLInputElement>('#false-breakout-toggle')!;
  try{falseBreak.checked=localStorage.getItem('pricesketch.gerchik.false-breakout')==='true';}catch{/* Сессия. */}
  const updateHistory = installGerchikHistory(chart);
  const breakout = document.querySelector<HTMLInputElement>('#breakout-toggle')!;
  const toggle = document.querySelector<HTMLInputElement>('#gerchik-levels')!;
  const badge = document.querySelector<HTMLElement>('#gerchik-metrics')!;
  const bounce = document.querySelector<HTMLInputElement>('#bounce-toggle')!;
  const status = document.querySelector<HTMLElement>('#bounce-status')!;
  const overlay = document.querySelector<HTMLElement>('#bounce-chart')!;
  function report(message: string) {
    status.textContent = overlay.textContent = message;
    status.hidden = overlay.hidden = !(bounce.checked || breakout.checked || falseBreak.checked);
  }
  let state: ChartMarketState;
  let key = '';
  let engine: LevelEngine | undefined;
  let request: AbortController | undefined;
  const format = (n: number | null) => n === null ? '—' : n.toLocaleString('ru-RU', { maximumFractionDigits: 3 });
  function render() {
    const bar = state.candles.at(-1);
    const instrument = findInstrument(state.ticker);
    updateHistory(state, undefined, priceStep(instrument?.ticker) ?? 0);
    chart.drawSetup();
    const working = state.timeframe === '1h' || state.timeframe === '15m';
    const selected = [bounce.checked && 'отбой', breakout.checked && 'пробой',falseBreak.checked&&'ложный пробой'].filter(Boolean).join(' и ');
    const idle = selected ? 'Ожидание ' + selected : 'Стратегии выключены';
    report(working ? (selected ? idle + ' · загрузка данных' : idle) : selected ? idle + ' · выберите H1 или M15' : idle);
    badge.hidden = !toggle.checked;
    if ((!toggle.checked && !((bounce.checked || breakout.checked || falseBreak.checked) && working)) || !bar || !instrument || !['1h','15m','5m','D'].includes(state.timeframe)) {
      request?.abort(); key = ''; engine = undefined;
      chart.drawLevels([]);
      badge.textContent = 'Уровни D1 · выберите 5m, 15m, 1h или D';
      return;
    }
    const day = candleStart(bar.time, 'D');
    const next = instrument.ticker + '/' + day;
    if (next !== key) {
      request?.abort(); key = next; engine = undefined;
      const controller = request = new AbortController();
      chart.drawLevels([]); badge.textContent = 'Загрузка D1…';
      void loadMarketPage(instrument, 'D', 0, controller.signal).then(page => {
        if (controller.signal.aborted) return;
        engine = new LevelEngine(page.candles, priceStep(instrument.ticker) ?? 0,options);
        render();
      }).catch(() => { if (!controller.signal.aborted) { key = ''; report('Данные D1 недоступны · ' + idle); badge.textContent = 'Данные D1 недоступны'; } });
      return;
    }
    if (!engine) return;
    updateHistory(state, engine, priceStep(instrument.ticker) ?? 0);
    const m = engine.snapshot(day, bar.close);
    chart.drawLevels(!toggle.checked ? [] : m.levels.filter(l => !l.isBroken).sort((a,b) => Math.abs(a.price-bar.close)-Math.abs(b.price-bar.close)).slice(0,8),options.levelColor);
    if ((bounce.checked || breakout.checked || falseBreak.checked) && working && state.candles.length >= 2) {
      const i = state.candles.length - 2;
      const closed = state.candles[i];
      const snapshot = engine.snapshot(candleStart(closed.time, 'D'), closed.close);
      const tick = priceStep(instrument.ticker) ?? 0;
      const candidates = [
        ...(bounce.checked ? BounceStrategy(state.candles, i, snapshot, tick,options) : []),
        ...(breakout.checked ? BreakoutStrategy(state.candles, i,
          n => engine!.snapshot(candleStart(state.candles[n].time,'D'),state.candles[n].close), tick,options) : []),
        ...(falseBreak.checked?FalseBreakoutStrategy(state.candles,i,snapshot,tick,options):[]),
      ];
      const setup = candidates.find(s => s.valid) ?? candidates[0];
      chart.drawSetup(setup,options);
      const reasons = { CHOP:'распил', APPROACH:'резкий подход', ATR:'нет запаса ATR', NO_TARGET:'нет встречного уровня', INSUFFICIENT_RR:'R:R ниже 3' };
      report(setup ? [setup.direction, setup.rejectionReason ? reasons[setup.rejectionReason] : setup.strategy === 'BOUNCE' ? 'Отбой' : setup.strategy==='FALSE_BREAKOUT'?'Ложный пробой · эксперимент':'Пробой',
        'Entry ' + format(setup.entryPrice), 'SL ' + format(setup.stopLoss), 'TP ' + format(setup.takeProfit),
        'R:R = 1:' + format(setup.riskRewardRatio), 'ATR пройден: ' + format(setup.atrUsedPercent) + '%'].join(' · ') : 'Ожидание ' + selected);
    }
    badge.textContent = 'Диапазон 5/14 ' + format(m.atr5) + ' / ' + format(m.atrD1) + ' · ' + format(m.passedAtrPercent)
      + '% · остаток ' + format(m.remainingAtrPoints) + (m.atrExhausted ? ' · ход исчерпан' : '');
  }
  chart.subscribeMarketState(next => { state = next; render(); });
  toggle.onchange = bounce.onchange = breakout.onchange = render;
  falseBreak.onchange=()=>{try{localStorage.setItem('pricesketch.gerchik.false-breakout',String(falseBreak.checked));}catch{/* Сессия. */}render();};
  form.addEventListener('change',()=>{try{const raw=Object.fromEntries([...form.querySelectorAll('input')].map(f=>[f.name,f.type==='color'?f.value:Number(f.value)]));options=gerchikParameters(raw);form.querySelector('input')!.setCustomValidity('');localStorage.setItem(prefsKey,JSON.stringify(options));key='';render();}catch{form.querySelector('input')!.setCustomValidity('Проверьте допустимость параметров');form.querySelector('input')!.reportValidity();}});
}
