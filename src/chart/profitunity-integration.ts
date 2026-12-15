import { anchoredLabel } from './label-anchor';
import {calculationWindow,calculationRangeText,calculationFailure} from './calculation-window';
import {calculationDepth,mountCalculationDepth,publishCalculationWindow} from '../ui/calculation-depth';
import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import type { MoexCandle } from '../data/moex';
import { isHidden, onLayerChange } from '../drawings/visibility';
import { smcChartInput } from './smc-view';
import { profitunityFamilies, profitunityParameters, defaultProfile } from '../trading-intelligence/profitunity/engine';
import type { ProfitunityFamily, ProfitunitySignal } from '../trading-intelligence/profitunity/engine';
import { preflightProfitunity, profitunityLimits } from '../trading-intelligence/profitunity/transport';
import type { ProfitunityEntry, ProfitunityJob, ProfitunityResponse } from '../trading-intelligence/profitunity/transport';
import { defaultProfitunityConfig, profitunityFields, profitunityNames, restoreProfitunityConfig } from './profitunity-settings';
import type { ProfitunityConfig } from './profitunity-settings';
export function mountProfitunity(chart: IChartApi, series: ISeriesApi<'Candlestick'>) {
    const root = document.getElementById('strategy-group-profitunity')!;
    const states = new Map<ProfitunityFamily, {
        config: ProfitunityConfig;
        status: HTMLOutputElement;
    }>();
    let calculationData:MoexCandle[]=[];
    let data: MoexCandle[] = [], symbol = '', frame = '', tick = 0, revision = 0, generation = 0, disposed = false;
    let entries: ProfitunityEntry[] = [], worker: Worker | undefined, timer: ReturnType<typeof setTimeout> | undefined, refresh = () => { };
    const stop = () => {
        generation++;
        if (timer)
            clearTimeout(timer);
        timer = undefined;
        if (worker) {
            worker.onmessage = worker.onerror = worker.onmessageerror = null;
            worker.terminate();
        }
        worker = undefined;
    };
    function run() {
        stop();
        publishCalculationWindow('profitunity','Profitunity');
        entries = [];
        refresh();
        if (disposed)
            return;
        const jobs: ProfitunityJob[] = [];
        for (const [family, state] of states) {
            state.status.textContent = '';
            if (!state.config.enabled)
                continue;
            try {
                const options = profitunityParameters({ profile: defaultProfile(family), ...state.config.options, features: [family] }, tick || 1);
                jobs.push({ family, options, observations: family === 'dimensions' || state.config.showAlligator });
            }
            catch (error) {
                state.status.textContent = 'Настройте: ' + String(error);
            }
        }
        if (!jobs.length)
            return;
        const status = (text: string) => {
            for (const job of jobs)
                states.get(job.family)!.status.textContent = text;
        };
        if (!symbol || !tick || data.length < 2) {
            status('Нет подтверждённых данных или шага цены');
            return;
        }
        const window=calculationWindow(data,calculationDepth(),profitunityLimits.bars),range=calculationRangeText(window);
        calculationData=window.bars;
        publishCalculationWindow('profitunity','Profitunity',window);
        const stateProfile = (family: ProfitunityFamily) => jobs.find(j => j.family === family)!.options.profile!;
        const requestId = generation;
        try {
            const input = smcChartInput(calculationData, symbol, frame, tick, revision, Date.now() / 1000);
            preflightProfitunity(input, jobs);
            worker = new Worker(new URL('../trading-intelligence/profitunity/worker.ts', import.meta.url), { type: 'module' });
            status('Расчёт Profitunity… · '+range);
            const fail = (message: string) => {
                if (generation !== requestId)
                    return;
                stop();
                entries = [];
                status(calculationFailure(message)+' · '+range);publishCalculationWindow('profitunity','Profitunity',window,message);
                refresh();
            };
            worker.onmessage = (event: MessageEvent<ProfitunityResponse>) => {
                if (generation !== requestId)
                    return;
                const response = event.data;
                if (!response || response.requestId !== requestId || typeof response.ok !== 'boolean') {
                    fail('Отказ: неверный ответ Profitunity Worker');
                    return;
                }
                if (!response.ok) {
                    fail('Отказ: ' + response.error);
                    return;
                }
                if (!Array.isArray(response.entries) || response.entries.length !== jobs.length || response.entries.some((e, i) => e.family !== jobs[i].family || !Array.isArray(e.signals) || !Array.isArray(e.observations) || !Number.isSafeInteger(e.processedBars))) {
                    fail('Отказ: неверный результат Worker');
                    return;
                }
                entries = response.entries;publishCalculationWindow('profitunity','Profitunity',window,'Готово');
                for (const entry of entries) {
                    const s = states.get(entry.family)!;
                    if (entry.family === 'dimensions') {
                        const last = entry.observations.at(-1), format = (n: number | undefined) => n === undefined ? 'прогрев' : n.toFixed(3);
                        s.status.textContent = last ? `Fractals ${last.fractalHigh ? '↑' : ''}${last.fractalLow ? '↓' : ''} · AO ${format(last.ao)} · AC ${format(last.ac)} · зона ${last.zoneReady ? last.zone : 'прогрев'} · Teeth ${format(last.teeth)}; Balance Line ${last.balanceLineEntry}` : 'Недостаточно данных';
                        s.status.textContent+=' · '+range;
                    }
                    else
                        s.status.textContent = `${entry.signals.length} событий · ${'эксперимент · ' + (stateProfile(entry.family))} · ${range}`;
                }
                stop();
                refresh();
            };
            worker.onerror = () => fail('Ошибка Profitunity Worker; результат очищен');
            worker.onmessageerror = () => fail('Ошибка structured clone; результат очищен');
            timer = setTimeout(() => fail('Отказ: превышено время расчёта'), profitunityLimits.timeoutMs);
            worker.postMessage({ requestId, input, jobs });
        }
        catch (error) {
            stop();
            status('Отказ: ' + calculationFailure(error)+' · '+range);publishCalculationWindow('profitunity','Profitunity',window,'Отказ: '+String(error));
        }
    }
    series.attachPrimitive({ attached(p) { refresh = p.requestUpdate; }, paneViews: () => [{ zOrder: () => 'top', renderer: () => ({ draw(target) {
                        if (isHidden('indicators'))
                            return;
                        target.useMediaCoordinateSpace(({ context: g, mediaSize: size }) => {
                            const positions = new Map<number, number>();
                            for (const entry of entries) {
                                const config = states.get(entry.family)!.config;
                                if (!config.enabled)
                                    continue;
                                if (config.showAlligator)
                                    for (const [key, color] of [['jaw', '#66a7f5'], ['teeth', '#ed859a'], ['lips', '#64d2ac']] as const) {
                                        g.save();
                                        g.strokeStyle = color;
                                        g.lineWidth = 1;
                                        g.globalAlpha = .65;
                                        g.beginPath();
                                        let started = false;
                                        for (const o of entry.observations) {
                                            const x = chart.timeScale().timeToCoordinate(o.time as UTCTimestamp), y = o[key] === undefined ? null : series.priceToCoordinate(o[key]!);
                                            if (x === null || y === null) {
                                                started = false;
                                                continue;
                                            }
                                            if (!started) {
                                                g.moveTo(x, y);
                                                started = true;
                                            }
                                            else
                                                g.lineTo(x, y);
                                        }
                                        g.stroke();
                                        g.restore();
                                    }
                                for (const signal of entry.signals) {
                                    if (!config.history && signal.index !== calculationData.length - 2)
                                        continue;
                                    const x = chart.timeScale().timeToCoordinate(signal.time as UTCTimestamp), y = series.priceToCoordinate(signal.price);
                                    if (x === null || y === null || x < 0 || x > size.width || y < 0 || y > size.height)
                                        continue;
                                    const up = signal.direction === 'bullish', key = Math.round(x), offset = positions.get(key) ?? 0;
                                    positions.set(key, offset + 1);
                                    const yy = y + (up ? 1 : -1) * (9 + offset * 12), radius = config.markerSize;
                                    g.save();
                                    g.fillStyle = config[signal.direction];
                                    g.strokeStyle = config[signal.direction];
                                    if (config.showAngulation && signal.profile === 'profitunity2021' && signal.lipsDistance !== undefined && signal.observation.lips !== undefined) {
                                        const edge = series.priceToCoordinate(up ? calculationData[signal.index].high : calculationData[signal.index].low), lip = series.priceToCoordinate(signal.observation.lips);
                                        if (edge !== null && lip !== null) {
                                            g.setLineDash([2, 3]);
                                            g.beginPath();
                                            g.moveTo(x, edge);
                                            g.lineTo(x, lip);
                                            g.stroke();
                                            g.setLineDash([]);
                                        }
                                    }
                                    if (config.markers) {
                                        g.beginPath();
                                        g.moveTo(x, yy + (up ? -radius : radius));
                                        g.lineTo(x - radius, yy + (up ? radius : -radius));
                                        g.lineTo(x + radius, yy + (up ? radius : -radius));
                                        g.closePath();
                                        g.fill();
                                    }
                                    if (config.labels && offset < 3) {
                                        const short: Record<ProfitunitySignal['kind'], string> = { 'divergent': 'BDB*', 'wise-1': 'I setup*', 'wise-1-break': up ? 'I↑*' : 'I↓*', 'wise-1-cancelled': 'I×*', 'wise-1-ambiguous': 'I?*', 'wise-2': 'II*', 'wise-3': 'III*', 'fractal-break': 'Fr', 'ao-zero': 'AO0', 'ao-saucer': 'AO∪', 'ao-twin': 'AO2', 'ac': 'AC', 'zone': 'Zone*', 'balance-break': 'BL*' };
                                        g.font = '10px system-ui';
                                        const label = anchoredLabel(x,yy,size.width,size.height,radius + 2,3);
                                    if(label)g.fillText(short[signal.kind],label.x,label.y);
                                    }
                                    g.restore();
                                }
                            }
                        });
                    } }) }] });
    for (const family of profitunityFamilies) {
        let config = defaultProfitunityConfig();
        try {
            config = restoreProfitunityConfig(JSON.parse(localStorage.getItem('pricesketch.profitunity.v1.' + family) ?? 'null'));
        }
        catch { }
        const row = document.createElement('div');
        row.className = 'indicator-row';
        row.dataset.profitunity = family;
        row.innerHTML = `<label class="indicator-choice"><input type="checkbox"><span>${profitunityNames[family]}</span></label><button type="button" class="indicator-gear" aria-label="Параметры: ${profitunityNames[family]}" aria-haspopup="dialog">⚙</button><output class="smc-status" role="status"></output>`;
        const state = { config, status: row.querySelector('output')! };
        states.set(family, state);
        const save = () => {
            try {
                localStorage.setItem('pricesketch.profitunity.v1.' + family, JSON.stringify(state.config));
            }
            catch {
                state.status.textContent = 'Не удалось сохранить настройки';
            }
        };
        const enabled = row.querySelector('input')!;
        enabled.checked = config.enabled;
        enabled.onchange = () => { state.config.enabled = enabled.checked; save(); run(); };
        const dialog = document.createElement('dialog');
        dialog.id = 'profitunity-settings-' + family;
        dialog.className = 'drawing-style menu-sheet indicator-options';
        dialog.setAttribute('aria-label', profitunityNames[family]);
        dialog.innerHTML = `<header class="debug-heading"><h2>${profitunityNames[family]}</h2><form method="dialog"><button class="debug-close" aria-label="Закрыть параметры">×</button></form></header><div class="settings-fields"><div class="profitunity-fields pa-fields"></div><button type="button" class="method-open">Применить</button><output role="status"></output></div>`;
        let read = () => state.config;
        row.querySelector('button')!.setAttribute('aria-controls', dialog.id);
        row.querySelector('button')!.onclick = () => { dialog.querySelector('output')!.textContent = ''; read = profitunityFields(family, state.config, dialog.querySelector('.profitunity-fields')!); dialog.showModal(); };
        dialog.querySelector<HTMLButtonElement>('.method-open')!.onclick = () => {
            try {
                const next = read();
                profitunityParameters({ profile: defaultProfile(family), ...next.options, features: [family] }, tick || 1);
                state.config = next;
                save();
                dialog.close();
                run();
            }
            catch (error) {
                dialog.querySelector('output')!.textContent = String(error);
            }
        };
        row.append(dialog);
        root.append(row);
    }
    mountCalculationDepth(root,()=>{revision++;run();});
    onLayerChange(refresh);
    addEventListener('pagehide', () => { disposed = true; stop(); entries = []; });
    addEventListener('pageshow', () => {
        if (disposed) {
            disposed = false;
            run();
        }
    });
    return { setData(bars: MoexCandle[], ticker: string | undefined, timeframe: string, step: number) { data = bars; symbol = ticker ?? ''; frame = timeframe; tick = step; revision++; run(); } };
}
