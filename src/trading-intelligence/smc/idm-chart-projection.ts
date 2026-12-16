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
    const last = l.observations.at(-1);
    const end = last?.endReasons.length ? last : undefined;
    return { direction: l.direction, price: l.pivot.price, pivotTime: l.pivot.time, bosTime: input.bars[l.index].time,
      confirmedAt: l.confirmedAt, availableAt: l.availableAt, endTime: end ? input.bars[end.index].time : null,
      endReasons: end?.endReasons.join('+') ?? '' };
  });
}
