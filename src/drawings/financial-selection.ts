import type { Drawing, InfoLineDrawing } from './model';
import type { PositionRecord } from '../position-engine/index';
import type { TradeJournalEntry } from '../storage/position-portfolio';

export function isPortfolioLine(line:Drawing):boolean {
  return line.type==='info-line'&&line.positionLink?.projectionOwner==='portfolio';
}
export type FinancialSelection={kind:'position';id:string}|{kind:'journal';id:string};

/** Resolve the selected projection against the owner's CURRENT records.
 * Never infer ownership from coordinates or from a position ID alone. */
export function resolveFinancialSelection(ticker:string,line:Drawing,positions:readonly PositionRecord[],
  journal:readonly TradeJournalEntry[]):FinancialSelection|undefined{
  if(line.type!=='info-line'||line.positionLink?.projectionOwner!=='portfolio')return undefined;
  const link=line.positionLink;
  const position=positions.find(p=>p.id===link.positionId&&p.ticker===ticker);
  if(position?.drawingVisibility==='hidden')return undefined;
  if(link.role==='active'){
    if(!position||position.status==='closed'||position.openLots<=0||
      (position.drawingId??'financial-position:'+position.id)!==line.id)return undefined;
    return {kind:'position',id:position.id};
  }
  if(link.role!=='closed_slice')return undefined;
  const slice=journal.find(s=>s.positionId===link.positionId&&s.ticker===ticker&&
    (s.drawingId??'financial-slice:'+s.id)===line.id);
  return slice?{kind:'journal',id:slice.id}:undefined;
}

/** Only an ordinary, unlocked data line can become a new position. */
export function isPromotableLine(line:Drawing):line is InfoLineDrawing {
  return line.type==='info-line'&&!line.positionLink&&!line.locked&&!line.alert&&line.points.length===2
    &&line.points.every(p=>Number.isFinite(p.time)&&Number.isFinite(p.price))
    &&line.points[0].time>=0&&line.points[0].price>0;
}
export function matchesPromotableLine(current:Drawing|undefined,expected:Drawing):boolean{
  return !!current&&isPromotableLine(current)&&isPromotableLine(expected)&&JSON.stringify(current)===JSON.stringify(expected);
}
