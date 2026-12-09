import test from 'node:test';
import assert from 'node:assert/strict';
import { DocumentReadQueue } from '../src/lib/documentReadQueue.js';
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return {promise,resolve}; };
test('OR and CR OCR calls run serially and a failed photo does not stop the next', async () => {
  const queue=new DocumentReadQueue(), hold=deferred(), calls=[];
  const first=queue.run(async()=>{calls.push('or');await hold.promise;throw Error('Timed out');});
  const failed=assert.rejects(first,/Timed out/);
  const second=queue.run(async()=>{calls.push('cr');return 'cr-token';});
  await Promise.resolve();assert.deepEqual(calls,['or']);
  hold.resolve();await failed;assert.equal(await second,'cr-token');assert.deepEqual(calls,['or','cr']);
});
test('replaced queued photos never reach OCR', async () => {
  const queue=new DocumentReadQueue(), hold=deferred(), abort=new AbortController();let called=false;
  const first=queue.run(()=>hold.promise);
  const old=queue.run(()=>{called=true;},abort.signal);
  const rejected=assert.rejects(old,{name:'AbortError'});abort.abort();await rejected;
  hold.resolve();await first;
  await queue.run(async()=>{});assert.equal(called,false);
});
test('cancelling a running caller does not let another OCR start before it finishes', async () => {
  const queue=new DocumentReadQueue(), hold=deferred(), abort=new AbortController();let nextStarted=false;
  const first=queue.run(()=>hold.promise,abort.signal);await Promise.resolve();
  const next=queue.run(()=>{nextStarted=true;});
  const rejected=assert.rejects(first,{name:'AbortError'});abort.abort();await rejected;
  await Promise.resolve();assert.equal(nextStarted,false);hold.resolve();await next;assert.equal(nextStarted,true);
});
