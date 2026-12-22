import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import type { Instrument, Timeframe } from '../data/instruments';
import type { MoexCandle } from '../data/moex';
import { onDrawingsChange, readDrawings, readMagnetMode } from '../storage/drawings';
import { createProjection } from './geometry';
import { createDrawingPrimitive } from './primitive';
import { createDrawing } from './model';
import type { Drawing, DrawingPoint } from './model';
import type { Pixel } from './geometry';
import { pickShape, translateDrawing } from './shapes';
import type { DrawingTarget } from './shapes';
import { canSelectAuxiliaryDrawing, canEditAuxiliaryDrawing } from './auxiliary-commands';
import type { AuxiliaryTool } from './auxiliary-commands';
import { validAnchors } from './placement';
import type { CandleCapture } from './candle-capture';
import { isHidden, onLayerChange } from './visibility';
import { onDisplayTimezoneChange } from '../chart/display-time';

type Series = ISeriesApi<'Candlestick'> | ISeriesApi<'Bar'> | ISeriesApi<'Line'>;

/** Non-editable, non-financial projection of committed user drawings.
 * Does not mount the input, tool dialogs, alert engine or portfolio writer. */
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
  const visible = () => isHidden('drawings') ? [] : lines.filter(line =>
    line.type !== 'long-position' && line.type !== 'short-position' &&
    !(line.type === 'info-line' && line.positionLink) &&
    (!line.appearance?.frames || line.appearance.frames.includes(frame)));
  const drawing = createDrawingPrimitive(projection, () => {
    const source = visible();
    const preview = draft ? source.map(line => line.id === draft?.id ? draft : line) : source;
    return { lines: stroke && !isHidden('drawings') ? [...preview, stroke] : preview,
      selected, anchors: isHidden('drawings') ? [] : anchors, capture: isHidden('drawings') ? undefined : capture };
  });
  series.attachPrimitive(drawing.primitive);
  function reload() {
    const id = ++generation;
    const requested = ticker;
    if (!requested || disposed) return;
    void readDrawings(requested).then(document => {
      if (disposed || generation !== id || ticker !== requested) return;
      lines = document?.lines ?? [];
      drawing.redraw();
    });
  }
  const unsubscribe = onDrawingsChange(changed => {
    if (ticker && (changed === undefined || changed === ticker)) reload();
  });
  const unlayer = onLayerChange(drawing.redraw);
  const untime = onDisplayTimezoneChange(drawing.redraw);
  return {
    setMarket(bars: readonly MoexCandle[], nextFrame: Timeframe, nextTicker?: Instrument['ticker']): void {
      if (disposed) return;
      if (frame !== nextFrame || ticker !== nextTicker) capture = undefined;
      frame = nextFrame;
      projection.setData(bars, frame);
      if (ticker !== nextTicker) {
        ticker = nextTicker;
        lines = []; selected = undefined; draft = undefined; stroke = undefined;
        projection.setTicker(ticker);
        reload();
      }
      drawing.redraw();
    },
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
      if (disposed || !transform || isHidden('drawings')) return undefined;
      return pickShape(visible().filter(canSelectAuxiliaryDrawing), selected, pixel, transform);
    },
    move(target: DrawingTarget, dx: number, dy: number): Drawing | undefined {
      const transform = projection.transform();
      if (disposed || !transform || isHidden('drawings')) return undefined;
      if (!canEditAuxiliaryDrawing(target.shape.drawing)) return undefined;
      const moved = translateDrawing(target, transform, dx, dy, readMagnetMode());
      return validAnchors(moved.type, moved.points, transform) ? moved : undefined;
    },
    select(id?: string) { selected = id; drawing.redraw(); },
    preview(value?: Drawing) { draft = value; drawing.redraw(); },
    count: () => disposed ? 0 : visible().length,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      generation++;
      unsubscribe(); unlayer(); untime();
      lines = [];
      series.detachPrimitive(drawing.primitive);
    },
  };
}
