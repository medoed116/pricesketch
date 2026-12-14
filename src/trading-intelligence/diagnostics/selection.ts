import { adapterLimits } from '../workers/adapters';
export const diagnosticSizes = [65, 500, 1000, 1017, 2000, 3264, 5000, 6000] as const;
export function validateDiagnosticSelection(selected: string, count: number, extended = false): void {
    if (!(selected === 'all' || selected === 'price-action' || selected === 'profitunity' || Object.hasOwn(adapterLimits, selected)) || !diagnosticSizes.includes(count as any) || count > 500 && (extended !== true || selected === 'all'))
        throw new Error('Invalid diagnostic selection: свыше500 выберите один вычислитель и подтвердите нагрузку');
}
