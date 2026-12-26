import { timeframes } from '../data/instruments';
import type { Timeframe } from '../data/instruments';
import { drawingTools, isAnnotation, normaliseDrawingDocument } from '../drawings/model';
import type { DrawingDocument, DrawingTool } from '../drawings/model';
import { isFibonacciType, normaliseFibonacciLevels, validFibonacciOptions } from '../drawings/fibonacci';
import { validAppearance } from '../drawings/appearance';
import { supportsAlert } from '../drawings/alert-rules';
import { steps } from '../drawings/placement';
import { exportDrawings, replaceDrawings } from './drawings';
import { exportPositionBackup, restorePositionBackup, restoreRawPositionBackup, validatePositionBackup } from './position-portfolio';

const settingsKeys = ['replicatw.market.preferences', 'replicatw.drawings.magnet', 'replicatw.drawings.average-entry-line'];
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

function validDrawing(value: unknown): boolean {
  if (!object(value) || typeof value.id !== 'string' || typeof value.type !== 'string' || !Object.hasOwn(drawingTools, value.type)
    || !Array.isArray(value.points) || !value.points.length || !object(value.style) || typeof value.locked !== 'boolean') return false;
  const style = value.style;
  return typeof style.color === 'string' && Number.isFinite(style.width) && ['solid', 'dashed', 'dotted'].includes(String(style.dash))
    && (value.type === 'brush' || (value.type === 'path' ? value.points.length >= 2 : value.points.length === steps[value.type as DrawingTool].length))
    && (value.alert === undefined || (supportsAlert({ type: value.type as DrawingTool }) && object(value.alert)
      && typeof value.alert.enabled === 'boolean' && typeof value.alert.activation === 'string' && Number.isSafeInteger(value.alert.since)
      && (value.alert.repeat === undefined || typeof value.alert.repeat === 'boolean')
      && (value.alert.ratio === undefined || Number.isFinite(value.alert.ratio))
      && (value.alert.afterMinute == null || Number.isSafeInteger(value.alert.afterMinute))
      && (value.alert.frame === undefined || timeframes.includes(value.alert.frame as Timeframe))))
    && (value.label === undefined || (typeof value.label === 'string' && value.label.length <= 160))
    && (value.levels === undefined || normaliseFibonacciLevels(value.levels)!==undefined)
    && (value.fibonacci === undefined || (isFibonacciType(value.type) && validFibonacciOptions(value.fibonacci)))
    && validAppearance(value.appearance)
    && [value.extendStart, value.extendEnd].every(flag => flag === undefined || typeof flag === 'boolean')
    && (value.degree === undefined || (typeof value.degree === 'number' && Number.isInteger(value.degree) && value.degree >= 0 && value.degree <= 14))
    && (value.connectingLines === undefined || typeof value.connectingLines === 'boolean')
    && (!isAnnotation(value.type as DrawingTool) || typeof value.text === 'string')
    && value.points.every(point => object(point) && Number.isFinite(point.time) && Number.isFinite(point.price));
}
export function validDrawingDocument(value: unknown): value is DrawingDocument {
  return object(value) && Array.isArray(value.lines) && value.lines.every(validDrawing)
    && Array.isArray(value.undo) && value.undo.every(item => Array.isArray(item) && item.every(validDrawing))
    && Array.isArray(value.redo) && value.redo.every(item => Array.isArray(item) && item.every(validDrawing));
}

export function installBackup(): void {
  document.querySelector<HTMLButtonElement>('#about-toggle')!.onclick = () => document.querySelector<HTMLDialogElement>('#about-dialog')!.showModal();
  const status = document.querySelector<HTMLElement>('#backup-status')!;
  const input = document.querySelector<HTMLInputElement>('#backup-file')!;
  document.querySelector<HTMLButtonElement>('#backup-export')!.onclick = async () => {
    try {
      const settings = Object.fromEntries(settingsKeys.map(key => [key, localStorage.getItem(key)]));
      const positionPortfolio = exportPositionBackup(localStorage);
      const data = { version: 1, drawings: await exportDrawings(), settings, positionPortfolio };
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url; link.download = 'pricesketch-backup.json'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = 'Файл сохранён.';
    } catch (error) { status.textContent = String(error); }
  };
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const data: unknown = JSON.parse(await file.text());
      if (!object(data) || data.version !== 1 || !object(data.drawings) || !object(data.settings)
        || !Object.values(data.drawings).every(validDrawingDocument)
        || !settingsKeys.every(key => data.settings && object(data.settings)
          && (data.settings[key] === undefined || data.settings[key] === null || typeof data.settings[key] === 'string'))) {
        throw new Error('Некорректный файл резервной копии');
      }
      if (data.positionPortfolio !== undefined) {
        if (!validatePositionBackup(data.positionPortfolio)) throw new Error('Схема торговых данных резервной копии повреждена');
      }
      if (!confirm('Заменить текущую разметку и настройки данными из файла?')) return;
      const drawings = Object.fromEntries(Object.entries(data.drawings).map(([ticker, value]) =>
        [ticker, normaliseDrawingDocument(value as DrawingDocument)]));
      const oldDrawings = await exportDrawings();
      const positionBefore = exportPositionBackup(localStorage);
      const keys = settingsKeys;
      const oldValues = new Map(keys.map(key => [key, localStorage.getItem(key)]));
      try {
        await replaceDrawings(drawings);
        for (const key of settingsKeys) {
          const value = data.settings[key];
          if (typeof value === 'string') localStorage.setItem(key, value); else localStorage.removeItem(key);
        }
        if (data.positionPortfolio !== undefined && !restorePositionBackup(data.positionPortfolio, localStorage)) throw new Error('Не удалось восстановить финансовые bucket');
      } catch (error) {
        let rollbackFailed = false;
        try { await replaceDrawings(oldDrawings); } catch { rollbackFailed = true; }
        for (const [key, value] of oldValues) {
          try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { rollbackFailed = true; }
        }
        if (!restoreRawPositionBackup(positionBefore, localStorage)) rollbackFailed = true;
        if (rollbackFailed) throw new Error('Импорт не завершён; также не удалось полностью восстановить прежние данные. Нужна ручная проверка backup.');
        throw error;
      }
      location.reload();
    } catch (error) { status.textContent = String(error); }
    finally { input.value = ''; }
  };
  document.querySelector<HTMLButtonElement>('#backup-import')!.onclick = () => input.click();
}
