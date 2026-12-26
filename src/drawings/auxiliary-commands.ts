import { createDrawing, drawingTools, editDocument, isAnnotation, stepHistory } from './model';
import type { Drawing, DrawingDocument, DrawingPoint, LineStyle } from './model';
import { steps, validAnchors } from './placement';
import { drawingSettings, type Settings } from './named-templates';
import { decodeStyleTemplate } from './style-templates';
import { validAppearance } from './appearance';
import type { Appearance } from './appearance';
import { degrees } from './degree';
import { isWave } from './elliott';
import { isFibonacci, normaliseFibonacciLevels, validFibonacciOptions } from './fibonacci';
import type { FibonacciOptions } from './fibonacci';

// Drawing tools only. Risk tools and unlinked data lines have no portfolio side effects.
export const auxiliaryToolGroups = {
  'Линии': ['trend-line', 'ray', 'extended-line', 'trend-angle', 'horizontal-line', 'horizontal-ray', 'vertical-line', 'cross-line'],
  'Каналы и вилы': ['channel', 'flat-channel', 'disjoint-channel', 'pitchfork', 'modified-schiff'],
  'Фибоначчи': ['fib-retracement', 'fib-extension', 'fib-channel', 'fib-time-zones', 'fib-fan', 'fib-trend-time', 'fib-circles', 'fib-arcs'],
  'Волны Эллиотта': ['elliott-impulse', 'elliott-correction', 'elliott-triangle', 'elliott-double', 'elliott-triple'],
  'Фигуры': ['arrow', 'rectangle', 'rotated-rectangle', 'circle', 'ellipse', 'triangle', 'path', 'brush'],
  'Текст': ['text', 'text-note', 'price-note', 'comment'],
  'Измерения': ['ruler', 'price-range', 'date-range', 'date-price-range', 'range-volume'],
  'Торговые инструменты': ['info-line','long-position','short-position'],
} as const;
export type AuxiliaryTool = typeof auxiliaryToolGroups[keyof typeof auxiliaryToolGroups][number];
export const auxiliaryTools = Object.fromEntries(Object.values(auxiliaryToolGroups).flat().map(tool => [tool, drawingTools[tool]])) as Record<AuxiliaryTool, string>;
export type AuxiliaryDrawingCommand = { readonly tool: AuxiliaryTool; readonly points: readonly DrawingPoint[]; readonly text?: string };
export const maxAuxiliaryStrokePoints = 1024;
export const variableAuxiliaryAnchors = (tool: AuxiliaryTool) => tool === 'path' || tool === 'brush';
export const auxiliaryPointCount = (tool: AuxiliaryTool) => steps[tool].length;

/** The primary engine calls this against its CURRENT document, never a stale copy
 * from another chart. Preserve the existing document and normal undo history. */
export function appendAuxiliaryDrawing(document: DrawingDocument, command: AuxiliaryDrawingCommand): DrawingDocument | undefined {
  const { tool, points } = command;
  if (!Object.hasOwn(auxiliaryTools, tool) ||
      (variableAuxiliaryAnchors(tool) ? points.length < 2 || points.length > maxAuxiliaryStrokePoints : points.length !== auxiliaryPointCount(tool)) ||
      !points.every(point => Number.isFinite(point.time) && Number.isFinite(point.price)) ||
      !validAnchors(tool, points) ||
      (variableAuxiliaryAnchors(tool) && points.some((p,i) => i > 0 && p.time === points[i-1].time && p.price === points[i-1].price))) return undefined;
  const copied = points.map(point => ({ ...point }));
  let line: Drawing;
  if (isAnnotation(tool)) {
    const text = command.text?.trim() ?? '';
    if (text.length > 160 || (!text && tool !== 'price-note')) return undefined;
    line = createDrawing(tool, copied, text);
  } else {
    if (command.text !== undefined) return undefined;
    line = createDrawing(tool, copied);
  }
  return editDocument(document, [...document.lines, line]);
}

export type AuxiliaryEditCommand =
  | { readonly kind: 'move'; readonly expected: Drawing; readonly points: readonly DrawingPoint[] }
  | { readonly kind: 'delete'; readonly expected: Drawing }
  | { readonly kind: 'text'; readonly expected: Drawing; readonly text: string }
  | { readonly kind: 'style'; readonly expected: Drawing; readonly style: LineStyle; readonly label: string }
  | { readonly kind: 'named'; readonly expected: Drawing; readonly settings: Settings }
  | { readonly kind: 'template'; readonly expected: Drawing; readonly style: LineStyle }
  | { readonly kind: 'lock'; readonly expected: Drawing; readonly locked: boolean }
  | { readonly kind: 'appearance'; readonly expected: Drawing; readonly appearance: Appearance }
  | { readonly kind: 'wave'; readonly expected: Drawing; readonly degree?: number; readonly connectingLines: boolean }
  | { readonly kind: 'extension'; readonly expected: Drawing; readonly extendStart: boolean; readonly extendEnd: boolean }
  | { readonly kind: 'levels'; readonly expected: Drawing; readonly levels: readonly number[] }
  | { readonly kind: 'fibonacci'; readonly expected: Drawing; readonly options: FibonacciOptions }
  | { readonly kind: 'undo' | 'redo' };

export function canSelectAuxiliaryDrawing(line: Drawing): boolean {
  return Object.hasOwn(auxiliaryTools, line.type) && !line.alert && !(line.type==='info-line'&&line.positionLink);
}
export function canEditAuxiliaryDrawing(line: Drawing): boolean {
  return canSelectAuxiliaryDrawing(line) && !line.locked;
}

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Work against the current owner document. Reject stale edits, locked or
 * alert-bearing drawings, and history steps affecting any protected objects. */
export function applyAuxiliaryEdit(document: DrawingDocument, command: AuxiliaryEditCommand): DrawingDocument | undefined {
  if (command.kind === 'undo' || command.kind === 'redo') {
    const next = stepHistory(document, command.kind);
    if (next === document) return undefined;
    const protectedLines = (lines: readonly Drawing[]) => lines.filter(line => !canSelectAuxiliaryDrawing(line));
    if (!equal(protectedLines(document.lines), protectedLines(next.lines))) return undefined;
    // A lock-only transition is reversible; locked objects cannot otherwise be
    // modified, removed or resurrected by auxiliary history.
    for (const line of [...document.lines,...next.lines].filter(line=>line.locked && canSelectAuxiliaryDrawing(line))) {
      const before=document.lines.find(value=>value.id===line.id), after=next.lines.find(value=>value.id===line.id);
      if(!before||!after||!equal({...before,locked:false},{...after,locked:false})) return undefined;
    }
    return next;
  }
  if (!('expected' in command)) return undefined;
  const current = document.lines.find(line => line.id === command.expected.id);
  if (!current || !canSelectAuxiliaryDrawing(current) || !equal(current, command.expected)) return undefined;
  const replace=(updated:Drawing)=>equal(updated,current)?undefined:editDocument(document,document.lines.map(line=>line===current?updated:line));
  if(command.kind==='lock') {
    if(typeof command.locked!=='boolean')return undefined;
    return replace({...current,locked:command.locked});
  }
  if(current.locked)return undefined;
  if(command.kind==='appearance'){
    if(!validAppearance(command.appearance)||!command.appearance)return undefined;
    const a=command.appearance;
    return replace({...current,appearance:{prices:a.prices,fontSize:a.fontSize,textAlign:a.textAlign,frames:a.frames?[...new Set(a.frames)]:undefined}});
  }
  if(command.kind==='wave'){
    if(!isWave(current.type)||typeof command.connectingLines!=='boolean'||
      (command.degree!==undefined&&(!Number.isInteger(command.degree)||!degrees[command.degree])))return undefined;
    return replace({...current,degree:command.degree,connectingLines:command.connectingLines});
  }
  if(command.kind==='extension'){
    if(current.type!=='trend-line'||typeof command.extendStart!=='boolean'||typeof command.extendEnd!=='boolean')return undefined;
    return replace({...current,extendStart:command.extendStart,extendEnd:command.extendEnd});
  }
  if(command.kind==='levels'){
    if(!isFibonacci(current))return undefined;
    const levels=normaliseFibonacciLevels(command.levels);
    if(!levels)return undefined;
    return replace({...current,levels});
  }
  if(command.kind==='fibonacci'){
    if(!isFibonacci(current)||!validFibonacciOptions(command.options))return undefined;
    const o=command.options;
    return replace({...current,fibonacci:{reverse:o.reverse,extendLeft:o.extendLeft,extendRight:o.extendRight,
      showTrend:o.showTrend,showPrices:o.showPrices,showRatios:o.showRatios,percent:o.percent,
      fillOpacity:o.fillOpacity,styles:o.styles.map(s=>({ratio:s.ratio,visible:s.visible,color:s.color,opacity:s.opacity}))}});
  }
  if (command.kind === 'delete') return editDocument(document, document.lines.filter(line => line !== current));
  if (command.kind === 'text') {
    const text = command.text.trim();
    if (!('text' in current) || !text || text.length > 160 || current.text === text) return undefined;
    return editDocument(document, document.lines.map(line => line === current ? {...current, text} : line));
  }
  if (command.kind === 'named') {
    try {
      const settings = drawingSettings({...current,...command.settings,type:current.type} as Drawing);
      return replace({...current,...settings});
    } catch { return undefined; }
  }
  if(command.kind==='template'){
    const style=decodeStyleTemplate(command.style);
    return style?replace({...current,style}):undefined;
  }
  if (command.kind === 'style') {
    const {color,width,dash}=command.style;
    const label=command.label.trim();
    if (!/^#[0-9a-f]{6}$/i.test(color) || ![1,2,3,4,5].includes(width) ||
        !['solid','dashed','dotted'].includes(dash) || label.length>160) return undefined;
    if (equal(current.style,command.style) && (current.label??'')===label) return undefined;
    const style:LineStyle={color,width,dash};
    return editDocument(document,document.lines.map(line=>line===current?{...line,style,label:label||undefined}:line));
  }
  const points = command.points;
  if (points.length !== current.points.length || !points.every(p => Number.isFinite(p.time) && Number.isFinite(p.price)) ||
      !validAnchors(current.type, points) || equal(current.points, points)) return undefined;
  return editDocument(document, document.lines.map(line => line === current ? { ...line, points: points.map(p => ({...p})) } : line));
}
