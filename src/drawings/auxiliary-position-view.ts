import { averageEntrySummaries, followPositionLine } from './position-links';
import type { AverageEntrySummary } from './position-links';
import type { Drawing } from './model';
import type { MoexCandle } from '../data/moex';
import type { Timeframe } from '../data/instruments';

export function isFinancialDrawing(line:Drawing):boolean {
  return line.type==='long-position'||line.type==='short-position'||(line.type==='info-line'&&!!line.positionLink);
}

/** Follow the primary chart's existing layer semantics. Never write a projected endpoint. */
export function projectAuxiliaryDrawings(lines:readonly Drawing[],bars:readonly MoexCandle[],frame:Timeframe,
  hidden: {drawings:boolean;positions:boolean}):Drawing[]{
  if(!bars.length)return [];
  return lines.filter(line=>!(line.type==='long-position'||line.type==='short-position'?hidden.positions:hidden.drawings)
    &&(!line.appearance?.frames||line.appearance.frames.includes(frame)))
    .map(line=>followPositionLine(line,bars,frame));
}

/** This is a pane-local valuation, not another portfolio or a journal operation. */
export function auxiliaryAverageEntries(lines:readonly Drawing[],bars:readonly MoexCandle[],enabled:boolean,
  pointValue?:number,tickSize?:number):AverageEntrySummary[]{
  const last=bars.at(-1);
  if(!enabled||!last)return [];
  // A malformed or incomplete specification must not disable the whole chart.
  // Never manufacture a price or point value to obtain a financial result.
  try{return averageEntrySummaries(lines,last.close,pointValue,tickSize);}catch{return [];}
}
