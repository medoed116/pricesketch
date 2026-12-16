import { epsilon, identity, positiveInteger } from './contracts';
import type { EventTime, Pivot, PivotOptions, SmcInput, StructureOptions } from './contracts';
import { structure } from './structure';
import { structureParameters } from './structure-core';
import { liquidity } from './liquidity';
import type { LiquidityEvent, LiquidityOptions } from './liquidity-types';

export interface StructuralIdmOptions {
  swing: PivotOptions;
  internal: PivotOptions;
  structure?: StructureOptions;
  liquidity?: Omit<LiquidityOptions, 'pivots'>;
  maxAgeBars?: number;
}

type EndReason = 'sweep' | 'run' | 'liquidity-expired' | 'liquidity-invalidated' | 'CHoCH' | 'replaced' | 'protection' | 'max-age';
export interface IdmObservation extends EventTime {
  liquidityEvents: LiquidityEvent[];
  structureEventId?: string;
  endReasons: EndReason[];
  intrabarOrder: 'unknown';
}
export interface StructuralIdm extends EventTime {
  id: string;
  direction: 'bullish' | 'bearish';
  pivot: Pivot;
  bosId: string;
  liquidityActivationId: string;
  observations: IdmObservation[];
}

export function structuralIdm(input: SmcInput, options: StructuralIdmOptions) {
  if (options.swing.scale !== 'swing' || options.internal.scale !== 'internal')
    throw new RangeError('Expected swing structure and internal liquidity');
  if (options.maxAgeBars !== undefined) positiveInteger(options.maxAgeBars);
  const { left, right, scale, equalPolicy } = options.swing;
  const swing = { left, right, scale, equalPolicy };
  const structureConfig = structureParameters(input, options.structure);
  const market = structure(input, swing, structureConfig);
  const pools = liquidity(input, { ...options.liquidity, pivots: [options.internal] });
  const parameters = { swing, structure: structureConfig, liquidity: pools.parameters, maxAgeBars: options.maxAgeBars };
  const { symbol, timeframe, version, tickSize } = input;
  const key = identity(input, { model: 'structural-idm-v1', tickSize, parameters }, 'idm');
  const labels: StructuralIdm[] = [];
  const breaks = new Map(market.events.filter(e => e.kind === 'BOS' || e.kind === 'CHoCH').map(e => [e.index, e]));
  const single = new Map(pools.zones.filter(z => z.source === 'single').map(z => [z.id, z.geometries[0].addedPivots[0]]));
  const candidates: Record<Pivot['kind'], Pivot[]> = { low: [], high: [] };
  const live = new Map<string, string>();
  const selected = new Map<string, StructuralIdm>();
  let cursor = 0;
  let active: StructuralIdm | undefined;
  for (const state of market.states) {
    const { index, confirmedAt, availableAt } = state;
    const time = { index, confirmedAt, availableAt };
    const structural = breaks.get(index);
    const changes = new Map<StructuralIdm, IdmObservation>();
    function observation(label: StructuralIdm) {
      let change = changes.get(label);
      if (!change) {
        change = { ...time, endReasons: [], liquidityEvents: [], intrabarOrder: 'unknown' };
        label.observations.push(change);
        changes.set(label, change);
      }
      return change;
    }
    while (cursor < pools.events.length && pools.events[cursor].index === index) {
      const event = pools.events[cursor++];
      const pivot = single.get(event.zoneId);
      if (!pivot) continue;
      if (event.kind === 'created') {
        candidates[pivot.kind].push(pivot);
        live.set(pivot.id, event.levelId);
      }
      const owner = live.get(pivot.id) === event.levelId ? selected.get(event.levelId) : undefined;
      if (event.kind === 'sweep' || event.kind === 'run' || event.kind === 'expired' || event.kind === 'invalidated') {
        live.delete(pivot.id);
        if (owner) {
          const change = observation(owner);
          change.endReasons.push(event.kind === 'expired' ? 'liquidity-expired' :
            event.kind === 'invalidated' ? 'liquidity-invalidated' : event.kind);
          change.liquidityEvents.push(event);
        }
      } else if (owner && event.kind === 'touch') {
        observation(owner).liquidityEvents.push(event);
      }
    }
    if (active) {
      if (structural?.kind === 'CHoCH') observation(active).endReasons.push('CHoCH');
      else {
        const up = active.direction === 'bullish';
        const guard = up ? state.protectedLow : state.protectedHigh;
        if (!guard || (up ? active.pivot.price - guard.price : guard.price - active.pivot.price)
            <= epsilon(input, active.pivot.price, guard.price)) observation(active).endReasons.push('protection');
      }
      if (parameters.maxAgeBars !== undefined && index - active.index >= parameters.maxAgeBars)
        observation(active).endReasons.push('max-age');
      const change = changes.get(active);
      if (change?.endReasons.length) {
        change.structureEventId = structural?.id;
        active = undefined;
      }
    }
    if (structural?.kind !== 'BOS' || structural.direction === 'neutral') continue;
    const bullish = structural.direction === 'bullish';
    const protection = bullish ? state.protectedLow : state.protectedHigh;
    if (!protection) continue;
    const low = bullish ? protection.price : structural.price;
    const high = bullish ? structural.price : protection.price;
    const list = candidates[bullish ? 'low' : 'high'];
    // Единственный internal-профиль подтверждает центры в порядке их появления.
    for (let j = list.length - 1; j >= 0; j--) {
      const pivot = list[j];
      if (pivot.time <= structural.pivotTime) break;
      const activation = live.get(pivot.id);
      const tolerance = epsilon(input, pivot.price, low, high);
      if (!activation || pivot.index >= index || pivot.price <= low + tolerance || pivot.price >= high - tolerance) continue;
      if (selected.has(activation)) break;
      if (active) {
        observation(active).endReasons.push('replaced');
        observation(active).structureEventId = structural.id;
      }
      active = { ...time, id: `${key}/${structural.direction}/${confirmedAt}/${pivot.time}`, direction: structural.direction,
        pivot, bosId: structural.id, liquidityActivationId: activation, observations: [] };
      selected.set(activation, active);
      labels.push(active);
      break;
    }
  }
  return { symbol, timeframe, version, tickSize, parameters, labels };
}
