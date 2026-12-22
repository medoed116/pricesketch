import { normaliseDrawingExtras } from './model';
import type { Drawing, DrawingPoint, InfoLineDrawing } from './model';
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

/** Linked trades may be edited only one handle at a time, never by moving the
 * whole shape or by dragging a historical closed slice. */
export function isEditablePortfolioLine(line:Drawing):line is InfoLineDrawing{
  return line.type==='info-line'&&line.positionLink?.projectionOwner==='portfolio'&&
    line.positionLink.role==='active'&&line.positionLink.lots>0&&!line.locked&&!line.alert&&line.points.length===2;
}
function persistedDrawingKey(line: Drawing): string {
  // IndexedDB добавляет значения по умолчанию и нормализует связь позиции.
  // Порядок полей объекта не влияет на смысл сохранённого документа.
  return JSON.stringify(normaliseDrawingExtras(line), (_key, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
  });
}
export function matchesEditablePortfolioLine(current:Drawing|undefined,expected:Drawing):current is InfoLineDrawing{
  return !!current&&isEditablePortfolioLine(current)&&isEditablePortfolioLine(expected)&&
    isEditablePortfolioLine(normaliseDrawingExtras(current))&&isEditablePortfolioLine(normaliseDrawingExtras(expected))&&
    persistedDrawingKey(current)===persistedDrawingKey(expected);
}
export function validFinancialAnchor(point:DrawingPoint):boolean{
  return Number.isFinite(point.time)&&point.time>=0&&Number.isFinite(point.price)&&point.price>0;
}
export function financialEndEdit(line:Drawing,point:DrawingPoint):InfoLineDrawing|undefined{
  if(!isEditablePortfolioLine(line)||!validFinancialAnchor(point))return undefined;
  const a=line.points[0],b=line.points[1];
  if((a.time===point.time&&a.price===point.price)||
    (b.time===point.time&&b.price===point.price&&!line.positionLink!.autoFollow))return undefined;
  return {...line,points:[a,{...point}],positionLink:{...line.positionLink!,autoFollow:false}};
}
