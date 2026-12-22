import { captureCandles, captureIndex, captureThree } from './candle-capture';
import type { CandleCapture, CaptureTool } from './candle-capture';
import type { MoexCandle } from '../data/moex';
import type { Timeframe } from '../data/instruments';

export type CaptureSelection = { readonly tool: CaptureTool; readonly firstTime?: number };
export type CaptureResult =
  | { readonly kind: 'pending'; readonly selection: CaptureSelection; readonly anchor: {time:number;price:number} }
  | { readonly kind: 'complete'; readonly snapshot: CandleCapture }
  | { readonly kind: 'invalid'; readonly message: string; readonly selection: CaptureSelection };

/** The first candle is identified by its exact timestamp, never its mutable index. */
export function selectCapture(selection: CaptureSelection, bars: readonly MoexCandle[], ticker: string, frame: Timeframe, time: number): CaptureResult {
  const index = captureIndex(bars, frame, time);
  if (index === undefined) return {kind:'invalid',message:'Коснитесь существующей свечи',selection};
  if (selection.tool === 'capture-range' && selection.firstTime === undefined) {
    const bar=bars[index];
    return {kind:'pending',selection:{tool:selection.tool,firstTime:bar.time},anchor:{time:bar.time,price:bar.close}};
  }
  const first = selection.firstTime === undefined ? index : bars.findIndex(bar=>bar.time===selection.firstTime);
  const snapshot=selection.tool==='capture-three' ? captureThree(bars,ticker,frame,index) : captureCandles(bars,ticker,frame,first,index);
  return snapshot ? {kind:'complete',snapshot} : {kind:'invalid',
    selection:{tool:selection.tool},
    message:selection.tool==='capture-three'?'Нужны обе соседние свечи':'Выберите от 1 до 20 доступных свечей'};
}
