import { expect, test } from 'bun:test';
import { createMarketPoller } from '../src/data/market-polling';

test('poller hides superseded and visibility cancellations, but reports timeout and network failure', async () => {
  const originalWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
  const originalDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
  const timers=new Map<number,{callback:()=>void,delay:number}>();
  let id=0;
  const doc=Object.assign(new EventTarget(),{hidden:false});
  const win={
    setTimeout(callback:()=>void,delay:number){timers.set(++id,{callback,delay});return id;},
    clearTimeout(key:number){timers.delete(key);},
  };
  Object.defineProperty(globalThis,'window',{configurable:true,value:win});
  Object.defineProperty(globalThis,'document',{configurable:true,value:doc});
  const errors:unknown[]=[];
  const runTimer=(delay:number)=>{
    const entry=[...timers].find(([,timer])=>timer.delay===delay);
    if(!entry) throw Error('Missing timer '+delay);
    timers.delete(entry[0]); entry[1].callback();
  };
  const settle=async()=>{for(let i=0;i<5;i++)await Promise.resolve();};
  const pending=(signal:AbortSignal)=>new Promise<void>((_,reject)=>{
    signal.addEventListener('abort',()=>reject(new Error('Fetch is aborted')),{once:true});
  });
  try {
    const poll=createMarketPoller(error=>errors.push(error));
    poll.setTask(pending,true);runTimer(0);
    poll.setTask(pending,true);await settle();
    expect(errors).toEqual([]);
    runTimer(0);
    doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));await settle();
    expect(errors).toEqual([]);
    doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));runTimer(0);
    runTimer(10000);await settle();
    expect(errors.map(e=>(e as Error).message)).toEqual(['Истекло время ожидания.']);
    poll.setTask(async()=>{throw new Error('HTTP 503');},true);runTimer(0);await settle();
    expect(errors.map(e=>(e as Error).message)).toEqual(['Истекло время ожидания.','HTTP 503']);
    poll.setTask();
  } finally {
    if(originalWindow)Object.defineProperty(globalThis,'window',originalWindow);else Reflect.deleteProperty(globalThis,'window');
    if(originalDocument)Object.defineProperty(globalThis,'document',originalDocument);else Reflect.deleteProperty(globalThis,'document');
  }
});
