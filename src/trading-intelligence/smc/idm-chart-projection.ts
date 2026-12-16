import type { SmcInput } from './contracts';
import { structuralIdm } from './structural-idm';
import { preflightIdm, type IdmParameters, type IdmLevel } from './idm-chart-contract';

export function projectIdm(input: SmcInput, p: IdmParameters, archiveEnds: readonly number[] = []): IdmLevel[] {
  preflightIdm(input, p);
  if (!Array.isArray(archiveEnds) || archiveEnds.length > input.bars.length) throw new RangeError('Границы сегментов IDM');
  const levels: IdmLevel[] = [];
  let start = 0;
  for (const end of archiveEnds) {
    if (!Number.isSafeInteger(end) || end <= start || end > input.bars.length) throw new RangeError('Граница сегмента IDM');
    const segment = projectSegment({ ...input, bars: input.bars.slice(start,end) }, p);
    levels.push(...segment.filter(level => level.state === 'taken'));
    start = end;
  }
  if (start < input.bars.length) levels.push(...projectSegment(start ? { ...input, bars: input.bars.slice(start) } : input, p));
  return levels;
}

function projectSegment(input: SmcInput, p: IdmParameters): IdmLevel[] {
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
