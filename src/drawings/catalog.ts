import { drawingTools } from './model';
import { captureTools } from './candle-capture';
import type { CaptureTool } from './candle-capture';
import type { DrawingTool } from './model';

type CatalogTool = DrawingTool | CaptureTool;
const names = { ...drawingTools, ...captureTools };
export const drawingCatalogGroups: Record<string, CatalogTool[]> = {
  'Избранное': [],
  'Инструменты': ['ruler', 'capture-three', 'capture-range'],
  'Линии тренда': ['trend-line', 'ray', 'info-line', 'extended-line', 'trend-angle', 'horizontal-line', 'horizontal-ray', 'vertical-line', 'cross-line', 'channel', 'flat-channel', 'disjoint-channel', 'pitchfork', 'modified-schiff'],
  'Ганн и Фибоначчи': ['fib-retracement', 'fib-extension', 'fib-channel', 'fib-time-zones', 'fib-fan', 'fib-trend-time', 'fib-circles', 'fib-arcs'],
  'Паттерны': ['elliott-impulse', 'elliott-correction', 'elliott-triangle', 'elliott-double', 'elliott-triple'],
  'Измерение и прогнозирование': ['long-position', 'short-position', 'price-range', 'date-range', 'date-price-range', 'range-volume'],
  'Геометрические фигуры': ['brush', 'arrow', 'rectangle', 'rotated-rectangle', 'path', 'circle', 'ellipse', 'triangle'],
  'Комментирование': ['text', 'text-note', 'price-note', 'comment'],
};

const icons: Record<CatalogTool, string> = {
  'capture-three': 'M3 3h19v19H3z M7 6v12m5 -14v17m5 -13v9',
  'capture-range': 'M2 3h21v19H2z M6 9h13M6 13h13M6 17h13',
  'trend-line': 'M5 20L21 4 M3 20a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M19 4a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
  ray: 'M4 21L23 2 M10 15a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
  'info-line': 'M2 20L20 2 M13 15h10v7H13z',
  'extended-line': 'M2 23L23 2 M6 18h3v3H6z M16 7h3v3h-3z',
  'trend-angle': 'M2 21h21 M2 21L22 2 M11 21q0 -4 -3 -6',
  'horizontal-line': 'M1 12h10m4 0h9 M11 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
  'horizontal-ray': 'M3 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M7 12h17',
  'vertical-line': 'M12 1v9m0 4v10 M10 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
  'cross-line': 'M12 1v22M1 12h22 M10 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
  arrow: 'M3 21L21 3 M12 3h9v9',
  circle: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0 -20 M10 12h4',
  triangle: 'M12 3L22 21H2Z',
  channel: 'M2 15L21 2 M5 23L24 10', pitchfork: 'M2 23L21 4 M6 13l5 5 M5 13l9 -9 M11 19l12 -12',
  'flat-channel': 'M3 5h18M3 18l18 -8M3 5v13M21 5v5',
  'disjoint-channel': 'M2 15l16 -10M7 22l16 -10M7 22v-2M18 5v2',
  'modified-schiff': 'M2 20l7 -5M9 15l13 -10M9 21L22 11M9 9L18 2M7 15h4',
  rectangle: 'M3 4h18v16H3z', 'rotated-rectangle': 'M2 15L15 2l7 7L9 22z',
  ellipse: 'M2 12a10 7 0 1 0 20 0a10 7 0 1 0 -20 0', path: 'M1 19l7 -10 7 7 8 -11m-6 0h6v6',
  brush: 'M2 22q2 -10 8 -9q6 3 4 6q-2 4 -12 3 M11 12L21 2',
  text: 'M4 6V3h16v3 M12 3v18m-4 0h8', 'text-note': 'M2 2h20v14H2z M7 6h10m-5 0v7 M12 16v7',
  'price-note': 'M2 2h20v14H2z M15 5q-8 -2 -6 2l6 3q1 4 -7 2m4 -10v12 M12 16v7',
  comment: 'M3 4h12a7 7 0 0 1 0 14H8l-6 4z', ruler: 'M2 17L17 2l5 5L7 22z M12 7l3 3m-7 1l3 3',
  'fib-trend-time': 'M2 21l7 -16 5 8M14 3v20M18 6v17M23 3v20',
  'fib-circles': 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0 -20 M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0 -10 M12 12h10',
  'fib-arcs': 'M2 15a10 10 0 0 1 20 0M7 15a5 5 0 0 1 10 0M12 15l7 -7',
  'fib-time-zones': 'M3 3v19M6 6v16M10 3v19M15 6v16M22 3v19M3 24h19',
  'fib-fan': 'M3 21L22 3M3 21L22 9M3 21L22 15M3 21h19',
  'fib-channel': 'M2 15L17 2M5 20L20 7M9 24L24 11M8 18l5 5',
  'fib-retracement': 'M2 4h20M5 9h17M2 15h20M5 21h17', 'fib-extension': 'M2 20L9 5l6 7 7 -10 M12 16h11m-15 5h15',
  'long-position': 'M2 4h20v17H2z M2 15h20 M12 12V6m-3 3l3 -3 3 3',
  'short-position': 'M2 4h20v17H2z M2 10h20 M12 12v6m-3 -3l3 3 3 -3',
  'price-range': 'M6 3h12M6 22h12M12 3v19M9 6l3 -3 3 3M9 19l3 3 3 -3',
  'date-range': 'M3 6v13M22 6v13M3 12h19M6 9l-3 3 3 3M19 9l3 3 -3 3',
  'date-price-range': 'M4 4h17v17H4z M8 17l9 -9 M11 8h6v6',
  'range-volume': 'M2 2v21 M3 5h11m-11 4h18m-18 4h14m-14 4h19m-19 4h8',
  'elliott-impulse': 'M1 22l5 -10 3 4 6 -12 3 5 5 -8',
  'elliott-correction': 'M1 3l7 13 7 -8 8 14', 'elliott-triangle': 'M1 2l5 20 5 -15 4 10 4 -8 4 5',
  'elliott-double': 'M1 4l7 15 6 -10 8 10', 'elliott-triple': 'M1 3l5 16 5 -10 4 8 4 -7 4 12',
};

export const drawingFavoritesKey = 'replicatw.drawings.favorites';
export const drawingFavoritesChanged = 'pricesketch:drawing-favorites-changed';
export function readDrawingFavorites(): Set<CatalogTool> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(drawingFavoritesKey) || '[]');
    return new Set(Array.isArray(stored) ? stored.filter((tool): tool is CatalogTool => typeof tool === 'string' && Object.hasOwn(names, tool)) : []);
  } catch { return new Set(); }
}
export function saveDrawingFavorites(favorites: ReadonlySet<CatalogTool>): void {
  try { localStorage.setItem(drawingFavoritesKey, JSON.stringify([...favorites])); } catch { /* Session-only favorites. */ }
  window.dispatchEvent(new Event(drawingFavoritesChanged));
}

export function installCatalog(choose: (tool: CatalogTool) => void) {
  const list = document.getElementById('drawing-tool-list')!;
  const tabs = document.getElementById('drawing-groups')!;
  const search = document.querySelector<HTMLInputElement>('#drawing-search')!;
  let favorites = readDrawingFavorites();
  let group = 'Линии тренда';
  let selected: CatalogTool;
  function render() {
    const query = search.value.trim().toLocaleLowerCase('ru');
    for (const tab of tabs.querySelectorAll('button')) tab.setAttribute('aria-pressed', String(!query && tab.textContent === group));
    document.getElementById('drawing-utilities')!.hidden = !!query || group !== 'Инструменты';
    const tools = query ? Object.values(drawingCatalogGroups).flat().filter(t => names[t].toLocaleLowerCase('ru').includes(query))
      : group === 'Избранное' ? Object.values(drawingCatalogGroups).flat().filter(t => favorites.has(t)) : drawingCatalogGroups[group];
    list.replaceChildren();
    for (const tool of tools) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'drawing-dialog-button tool-tile';
      button.dataset.tool = tool;
      button.setAttribute('aria-pressed', String(tool === selected));
      button.title = names[tool] + ' · Удерживайте для избранного';
      button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 25 25"><path d="' + icons[tool] + '"/></svg><span></span>';
      button.lastElementChild!.textContent = names[tool];
      button.toggleAttribute('data-star', favorites.has(tool));
      const toggle = () => {
        if (favorites.has(tool)) favorites.delete(tool); else favorites.add(tool);
        saveDrawingFavorites(favorites);
        button.toggleAttribute('data-star', favorites.has(tool));
      };
      let timer: number | undefined, held = false;
      button.onpointerdown = () => { held = false; timer = window.setTimeout(() => { toggle(); held = true; }, 550); };
      button.onpointerup = button.onpointercancel = button.onpointerleave = () => clearTimeout(timer);
      button.oncontextmenu = event => event.preventDefault();
      button.onkeydown = event => { if (event.key === 'F2') { event.preventDefault(); toggle(); render(); } };
      button.onclick = () => { if (!held) choose(tool); else render(); };
      list.append(button);
    }
    if (!tools.length) list.textContent = query ? 'Инструменты не найдены' : 'Удерживайте инструмент, чтобы добавить его в избранное.';
  }
  for (const name of Object.keys(drawingCatalogGroups)) {
    const tab = document.createElement('button');
    tab.textContent = name;
    tab.onclick = () => { group = name; search.value = ''; render(); };
    tabs.append(tab);
  }
  search.oninput = render;
  window.addEventListener(drawingFavoritesChanged, () => { favorites = readDrawingFavorites(); render(); });
  render();
  return (tool: CatalogTool) => {
    selected = tool;
    for (const item of list.querySelectorAll<HTMLElement>('[data-tool]')) item.setAttribute('aria-pressed', String(item.dataset.tool === tool));
  };
}
