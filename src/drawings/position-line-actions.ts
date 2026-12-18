import type { InstrumentSpec, PositionRecord } from '../position-engine/index';
import type { BadgeAnchor } from './model';

export type PositionLineAction =
  | { kind: 'save'; ticker: string; drawingId: string; positionId: string; direction: 'long' | 'short'; lots: number;
    entryPrice: number; openedAtTime: number; entryFeeAllocated: number; autoFollow: boolean; followOffsetBars: number;
    badgeAnchor: BadgeAnchor; spec: InstrumentSpec }
  | { kind: 'close'; ticker: string; drawingId: string; positionId: string; closeLots: number; exitPrice: number; exitTime: number }
  | { kind: 'hide'; ticker: string; drawingId: string; positionId: string };

export type PositionLineActionHandler = (action: PositionLineAction) => Promise<boolean>;

export function createPositionLineActionBus() {
  const handlers = new Set<PositionLineActionHandler>();
  return {
    subscribe(handler: PositionLineActionHandler): () => void { handlers.add(handler); return () => handlers.delete(handler); },
    async dispatch(action: PositionLineAction): Promise<boolean> {
      for (const handler of handlers) if (await handler(action)) return true;
      return false;
    },
  };
}

/** Snapshot type is re-exported here so the drawing editor never mutates financial records directly. */
export type PositionLineRecord = PositionRecord;
