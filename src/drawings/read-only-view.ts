import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import type { Instrument, Timeframe } from '../data/instruments';
import type { MoexCandle } from '../data/moex';
import { onDrawingsChange, readDrawings, readMagnetMode, readShowAverageEntryLine, onAverageEntryLineChange } from '../storage/drawings';
import { projectAuxiliaryDrawings, auxiliaryAverageEntries, isFinancialDrawing } from './auxiliary-position-view';
import type { AverageEntrySummary } from './position-links';
import { createProjection } from './geometry';
import { createDrawingPrimitive } from './primitive';
import { createDrawing } from './model';
import type { Drawing, DrawingPoint } from './model';
import type { Pixel } from './geometry';
import { pickShape, translateDrawing } from './shapes';
import type { DrawingTarget } from './shapes';
import { canSelectAuxiliaryDrawing, canEditAuxiliaryDrawing } from './auxiliary-commands';
import { isPortfolioLine,isEditablePortfolioLine } from './financial-selection';
import type { AuxiliaryTool } from './auxiliary-commands';
import { validAnchors } from './placement';
import type { CandleCapture } from './candle-capture';
import { isHidden, onLayerChange } from './visibility';
import { onDisplayTimezoneChange } from '../chart/display-time';

type Series = ISeriesApi<'Candlestick'> | ISeriesApi<'Bar'> | ISeriesApi<'Line'>;

/** Projection of committed drawings, including read-only financial objects.
 * No independent portfolio writer, alert engine or position actions. */
export function mountReadOnlyDrawings(chart: IChartApi, series: Series) {
  const projection = createProjection(chart, series);
  let ticker: Instrument['ticker'] | undefined;
  let frame: Timeframe = '1h';
  let lines: readonly Drawing[] = [];
  let anchors: readonly DrawingPoint[] = [];
  let selected: string | undefined;
  let draft: Drawing | undefined;
  let stroke: Drawing | undefined;
  let capture: CandleCapture | undefined;
  let disposed = false;
  let generation = 0;
  let bars:readonly MoexCandle[]=[];
  let projected:readonly Drawing[]=[];
  let averages:readonly AverageEntrySummary[]=[];
  let showAverage=readShowAverageEntryLine();
  const visible=()=>projected;
  function refreshProjection(){
    projected=projectAuxiliaryDrawings(lines,bars,frame,{drawings:isHidden('drawings'),positions:isHidden('positions')});
    const transform=projection.transform();
    averages=auxiliaryAverageEntries(lines,bars,showAverage&&!isHidden('positions'),transform?.pointValue,transform?.tickSize);
    drawing.redraw();
  }
  const drawing = createDrawingPrimitive(projection, () => {
    const source = visible();
    const preview = draft ? source.map(line => line.id === draft?.id ? draft : line) : source;
    return { lines: stroke && !isHidden('drawings') ? [...preview, stroke] : preview,
      selected, anchors: isHidden('drawings') ? [] : anchors, capture: isHidden('drawings') ? undefined : capture, averageEntries:averages };
  });
  series.attachPrimitive(drawing.primitive);
  function reload() {
    const id = ++generation;
    const requested = ticker;
    if (!requested || disposed) return;
    void readDrawings(requested).then(document => {
      if (disposed || generation !== id || ticker !== requested) return;
      lines = document?.lines ?? [];
      refreshProjection();
    });
  }
  const unsubscribe = onDrawingsChange(changed => {
    if (ticker && (changed === undefined || changed === ticker)) reload();
  });
  const unlayer = onLayerChange(refreshProjection);
  const unaverage=onAverageEntryLineChange(value=>{showAverage=value;refreshProjection();});
  const untime = onDisplayTimezoneChange(drawing.redraw);
  return {
    setMarket(nextBars: readonly MoexCandle[], nextFrame: Timeframe, nextTicker?: Instrument['ticker']): void {
      if (disposed) return;
      if (frame !== nextFrame || ticker !== nextTicker) capture = undefined;
      frame = nextFrame;
      bars=nextBars;
      projection.setData(bars, frame);
      if (ticker !== nextTicker) {
        ticker = nextTicker;
        lines = []; selected = undefined; draft = undefined; stroke = undefined;
        projection.setTicker(ticker);
        reload();
      }
      refreshProjection();
    },
    pixelAt(point:DrawingPoint) { return projection.transform()?.point(point); },
    pointAt(pixel: Pixel, magnet = true): DrawingPoint | undefined {
      if (disposed || !ticker || isHidden('drawings')) return undefined;
      const transform = projection.transform();
      if (!transform || pixel.x < 0 || pixel.y < 0 || pixel.x >= transform.size.width || pixel.y >= transform.size.height) return undefined;
      return transform.unproject(pixel, magnet ? readMagnetMode() : 'off');
    },
    prepareAnchor(tool: AuxiliaryTool, point: DrawingPoint): DrawingPoint | undefined {
      const transform = projection.transform();
      if (disposed || !transform || isHidden('drawings')) return undefined;
      return tool === 'range-volume' ? { ...point, time: transform.snapBarTime(point.time) } : point;
    },
    validPoints(tool: AuxiliaryTool, points: readonly DrawingPoint[]): boolean {
      const transform = projection.transform();
      return !disposed && !!transform && validAnchors(tool, points, transform);
    },
    setCapture(value?: CandleCapture) {
      if (disposed) return;
      capture = value && value.ticker === ticker && value.frame === frame ? value : undefined;
      drawing.redraw();
    },
    strokePreview(points?: readonly DrawingPoint[]) {
      if (disposed) return;
      stroke = points && points.length >= 2 ? (stroke ? {...stroke, points} : createDrawing('brush', points)) : undefined;
      drawing.redraw();
    },
    setAnchors(value: readonly DrawingPoint[]) {
      if (disposed) return;
      anchors = value;
      drawing.redraw();
    },
    pick(pixel: Pixel): DrawingTarget | undefined {
      const transform = projection.transform();
      if (disposed || !transform) return undefined;
      return pickShape(visible().filter(line=>canSelectAuxiliaryDrawing(line)||isPortfolioLine(line)), selected, pixel, transform);
    },
    move(target: DrawingTarget, dx: number, dy: number): Drawing | undefined {
      const transform = projection.transform();
      if (disposed || !transform) return undefined;
      const line=target.shape.drawing;
      const current=visible().find(value=>value.id===line.id);
      if(!current||JSON.stringify(current)!==JSON.stringify(line))return undefined;
      if(!canEditAuxiliaryDrawing(line)&&!(isEditablePortfolioLine(line)&&(target.handle===0||target.handle===1)))return undefined;
      const moved = translateDrawing(target, transform, dx, dy, readMagnetMode());
      return validAnchors(moved.type, moved.points, transform) ? moved : undefined;
    },
    sourceForMove(line:Drawing):Drawing|undefined {
      const current=visible().find(value=>value.id===line.id);
      if(!current||JSON.stringify(current)!==JSON.stringify(line))return undefined;
      return lines.find(value=>value.id===line.id);
    },
    select(id?: string) { selected = id; drawing.redraw(); },
    preview(value?: Drawing) { draft = value; drawing.redraw(); },
    count: () => disposed ? 0 : visible().length,
    financialCount:()=>disposed?0:visible().filter(isFinancialDrawing).length,
    averageCount:()=>disposed?0:averages.length,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      generation++;
      unsubscribe(); unlayer(); untime(); unaverage();
      lines = []; bars=[]; projected=[]; averages=[];
      series.detachPrimitive(drawing.primitive);
    },
  };
}
