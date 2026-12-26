import { scanAlerts } from './alert-scan';
import type { Job, Result } from './alert-worker-client';

const tasks = new Map<number,AbortController>();
self.onmessage = async ({data}:MessageEvent<Job|{cancel:number}>) => {
  if ('cancel' in data) { tasks.get(data.cancel)?.abort(); return; }
  const {id,ticker,lines,cursors,publication} = data;
  const controller = new AbortController();
  tasks.set(id,controller);
  const result:Result = {id,cursors,hits:[]};
  const indices = new Map(lines.map((line,i)=>[line,i]));
  try {
    await scanAlerts(ticker,lines,controller.signal,{
      snapshot(time,stamp) { result.time=time; result.stamp=stamp; },
      alreadyChecked: stamp=>stamp===publication,
      cursor: line=>cursors[indices.get(line)!],
      remember(line,time) { cursors[indices.get(line)!]=time; },
      active: ()=>true,
      fire(line,event) { result.hits.push([indices.get(line)!,event]); },
    });
  } catch { result.error=true; }
  finally { tasks.delete(id); }
  if (!controller.signal.aborted) self.postMessage(result);
};
