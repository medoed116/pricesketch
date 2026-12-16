import type { SmcInput } from './contracts';
import { structuralIdm } from './structural-idm';
import { preflightIdm, type IdmParameters, type IdmLevel } from './idm-chart-contract';

export function projectIdm(input: SmcInput, p: IdmParameters): IdmLevel[] {
  preflightIdm(input, p);
  const { labels } = structuralIdm(input, {
    swing: { scale: 'swing', equalPolicy: 'reject', left: p.swingLeft, right: p.swingRight },
    internal: { scale: 'internal', equalPolicy: 'reject', left: p.internalLeft, right: p.internalRight },
    liquidity: { penetrationTicks: p.penetrationTicks, sweepReturnTicks: p.sweepReturnTicks, runTicks: p.runTicks },
    maxAgeBars: p.maxAgeBars ?? undefined,
  });
  return labels.map(l => {
    const transition = l.observations.find(o => o.endReasons.length);
    const taken = l.observations.find(o => o.endReasons.some(r => r === 'sweep' || r === 'run'));
    return { id: l.id, state: taken ? 'taken' : transition ? 'inactive' : 'primary',
      structuralEnd: transition ? input.bars[transition.index].time : null,
      structuralReasons: transition?.endReasons.join('+') ?? '', direction: l.direction, price: l.pivot.price, pivotTime: l.pivot.time, bosTime: input.bars[l.index].time,
      confirmedAt: l.confirmedAt, availableAt: l.availableAt, endTime: taken ? input.bars[taken.index].time : null,
      endReasons: taken?.endReasons.find(r => r === 'sweep' || r === 'run') ?? '' };
  });
}
