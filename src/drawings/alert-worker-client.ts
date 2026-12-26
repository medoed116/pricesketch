import type { scanAlerts } from './alert-scan';
import type { AlertEvent } from './alert-rules';
import type { Drawing } from './model';

export type Job = { id:number; ticker:Parameters<typeof scanAlerts>[0]; lines:readonly Drawing[];
  cursors:(number|undefined)[]; publication?:string };
export type Result = { id:number; time?:number; stamp?:string; error?:boolean;
  cursors:(number|undefined)[]; hits:[number,AlertEvent][] };
let worker:Worker|undefined;
let unavailable = false;
let next = 0;
export function releaseAlertWorker() {
  worker?.terminate();
  worker = undefined;
}

// Один поток для всех активных инструментов. При запрете Worker сохраняем местную проверку.
export const scanInBackground: typeof scanAlerts = async (ticker,lines,signal,hooks) => {
  if (signal.aborted) return;
  if (!unavailable) {
    try { worker ??= new Worker(new URL('./alert.worker.ts',import.meta.url),{type:'module'}); }
    catch { unavailable = true; }
  }
  const target = worker;
  if (!target) return (await import('./alert-scan')).scanAlerts(ticker,lines,signal,hooks);
  const job:Job = {id:++next,ticker,lines,cursors:lines.map(hooks.cursor),publication:hooks.publication};
  const result = await new Promise<Result>((resolve,reject)=>{
    function finish() {
      target!.removeEventListener('message',receive);
      target!.removeEventListener('error',failed);
      signal.removeEventListener('abort',cancel);
    }
    function receive({data}:MessageEvent<Result>) {
      if (data.id !== job.id) return;
      finish();
      resolve(data);
    }
    function failed() {
      finish();
      unavailable = true;
      releaseAlertWorker();
      reject(Error('Ошибка потока проверки'));
    }
    function cancel() {
      finish();
      target!.postMessage({cancel:job.id});
      reject(signal.reason);
    }
    signal.addEventListener('abort',cancel,{once:true});
    target.addEventListener('message',receive);
    target.addEventListener('error',failed);
    try { target.postMessage(job); } catch (error) { finish(); reject(error); }
  });
  if (signal.aborted) return;
  if (result.time !== undefined && result.stamp) hooks.snapshot(result.time,result.stamp);
  for (const [index,[i,event]] of result.hits.entries()) {
    if (index && index%40===0) await new Promise(resolve=>setTimeout(resolve,0));
    if (signal.aborted) return;
    if (hooks.active(lines[i])) hooks.fire(lines[i],event);
  }
  result.cursors.forEach((time,i)=>{ if (time!==undefined && hooks.active(lines[i])) hooks.remember(lines[i],time); });
  if (result.error) throw Error('Проверка неполная');
};
