import type { FeeSources, InstrumentSpec, PositionRecord } from '../position-engine/index';
import type { BadgeAnchor } from './model';

export type PositionLineAction =
  | { kind: 'save'; ticker: string; drawingId: string; positionId: string; direction: 'long' | 'short'; lots: number;
    entryPrice: number; openedAtTime: number; entryFeeAllocated: number; autoFollow: boolean; followOffsetBars: number;
    badgeAnchor: BadgeAnchor; spec: InstrumentSpec; coordinateEdit?: boolean;
    brokerEntryFee?: number; exchangeEntryFee?: number; entryFeeSources?: FeeSources;
    fixedEntryFees?: { brokerFee: number; exchangeFee: number; total: number; sources: FeeSources }; updateDefaultFeeConfig?: boolean }
  | { kind: 'close'; ticker: string; drawingId: string; positionId: string; expectedOpenLots: number;
    closeLots: number; exitPrice: number; exitTime: number }
  | { kind: 'hide'; ticker: string; drawingId: string; positionId: string };

export type PositionLineActionResult = 'saved' | 'saved_pending_projection' | 'fee_mismatch' | 'not_saved';
export type PositionLineActionHandler = (action: PositionLineAction) => Promise<PositionLineActionResult>;

export function createPositionLineActionBus() {
  const handlers = new Set<PositionLineActionHandler>();
  return {
    subscribe(handler: PositionLineActionHandler): () => void { handlers.add(handler); return () => handlers.delete(handler); },
    async dispatch(action: PositionLineAction): Promise<PositionLineActionResult> {
      for (const handler of handlers) return handler(action);
      return 'not_saved';
    },
  };
}

/** Snapshot type is re-exported here so the drawing editor never mutates financial records directly. */
export type PositionLineRecord = PositionRecord;
