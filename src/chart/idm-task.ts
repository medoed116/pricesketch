import type { SmcInput } from '../trading-intelligence/smc/contracts';
import { checkIdmLevels, preflightIdm, type IdmLevel, type IdmParameters } from '../trading-intelligence/smc/idm-chart-contract';

export class IdmTask {
  private worker?: Worker;
  private timer?: ReturnType<typeof setTimeout>;
  private generation = 0;
  constructor(private create = () => new Worker(new URL('../trading-intelligence/smc/idm-chart.worker.ts', import.meta.url), { type: 'module' })) {}
  cancel() {
    this.generation++;
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = undefined;
  }
  run(input: SmcInput, parameters: IdmParameters, publish: (levels: IdmLevel[]) => void, fail: (error: unknown) => void, archiveEnds: readonly number[] = []) {
    this.cancel();
    const id = this.generation;
    const reject = (error: unknown) => {
      if (this.generation !== id) return;
      this.cancel();
      fail(error);
    };
    try {
      preflightIdm(input, parameters);
      const worker = this.worker = this.create();
      worker.onerror = worker.onmessageerror = () => reject(new Error('Ошибка транспорта IDM Worker'));
      worker.onmessage = ({ data }) => {
        if (id !== this.generation) return;
        try {
          if (data?.id !== id || Object.keys(data).length !== 2) throw new Error('Ответ IDM Worker');
          if (typeof data.error === 'string') throw new Error(data.error.slice(0, 1024));
          checkIdmLevels(data.levels, input.bars.length);
        } catch (error) { reject(error); return; }
        this.cancel();
        publish(data.levels);
      };
      this.timer = setTimeout(() => reject(new Error('Тайм-аут IDM Worker')), 15000);
      worker.postMessage({ id, input, parameters, archiveEnds });
    } catch (error) { reject(error); }
  }
}
