import { adapterLimits } from './adapters';
import type { Adapter } from './adapters';
import { diagnosticHeavyAdapters, workerHistoryCapacity, validateCapacityCommand, type WorkerCapacityProfile } from './capacity';
/** Рабочая ёмкость визуального транспорта; raw таблица и её политика независимы. */
export function chartHistoryCapacity(adapter: Adapter, profile: WorkerCapacityProfile = 'production'): number {
    if (profile !== 'production')
        return workerHistoryCapacity(adapter, profile);
    if (!Object.hasOwn(adapterLimits, adapter))
        throw new Error('Invalid chart adapter');
    return diagnosticHeavyAdapters.includes(adapter as typeof diagnosticHeavyAdapters[number]) ? 3264 : adapterLimits[adapter].history;
}
/** Проверка длины до clone, с прежними packet и диагностическими ограничениями. */
export function preflightChartInputLimits(adapter: Adapter, command: any, profile: WorkerCapacityProfile = 'production'): void {
    if (!command || typeof command !== 'object' || Array.isArray(command))
        throw new Error('Invalid chart command');
    const length = (bars: unknown, limit: number) => { if (!Array.isArray(bars) || !Number.isSafeInteger(bars.length) || bars.length > limit)
        throw new Error('LIMIT: chart input before clone'); };
    if (['init', 'reset', 'updateSnapshot'].includes(command.kind))
        length(command.input?.bars, chartHistoryCapacity(adapter, profile));
    if (command.kind === 'append')
        length(command.bars, adapterLimits[adapter].packet);
    validateCapacityCommand(adapter, command, profile);
}
