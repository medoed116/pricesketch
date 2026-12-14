import type { MoexCandle } from '../data/moex';
import type { SmcInput } from '../trading-intelligence/smc/contracts';
export {projectSmcShapes as smcShapes} from '../trading-intelligence/smc/chart-projection';
import type {SmcShape} from '../trading-intelligence/smc/chart-projection';
export type {SmcShape} from '../trading-intelligence/smc/chart-projection';
/** Время следующего бара — консервативная верхняя граница закрытия; последний бар исключён. */
export function smcChartInput(data: readonly MoexCandle[], symbol: string, timeframe: string, tickSize: number, revision: number, now: number): SmcInput {
    return { symbol, timeframe, tickSize, version: `chart-snapshot-${revision}`, asOf: now, bars: data.slice(0, -1).map((b, i) => ({ ...b, closeTime: data[i + 1].time, closed: data[i + 1].time <= now, availableAt: now })) };
}
/** Уровни живут до границы состояния; короткий штрих оставляем только у точечных маркеров. */
export function smcHorizontalEnd(shape:SmcShape,start:number,width:number,coordinate:(time:number)=>number|null):number|null {
 if(!shape.level)return Math.min(width,start+70);
 const end=shape.end===undefined?width:coordinate(shape.end);
 return end===null?null:Math.min(width,end);
}
