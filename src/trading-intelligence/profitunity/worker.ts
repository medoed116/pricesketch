import { calculateProfitunity } from './transport';
import type { ProfitunityRequest } from './transport';
const scope = globalThis as unknown as {
    onmessage: ((event: MessageEvent<ProfitunityRequest>) => void) | null;
    postMessage(value: unknown): void;
};
scope.onmessage = event => scope.postMessage(calculateProfitunity(event.data));
