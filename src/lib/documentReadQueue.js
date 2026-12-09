/** Serialize expensive OCR requests; queued cancellation never starts an obsolete upload. */
export class DocumentReadQueue {
  constructor() { this.tail = Promise.resolve(); }
  run(task, signal) {
    const cancelled = () => Object.assign(new Error('Document reading cancelled.'), { name: 'AbortError' });
    const execution = this.tail.then(() => {
      if (signal?.aborted) throw cancelled();
      return task();
    });
    // A caller may cancel immediately, but the next task still waits for actual completion.
    this.tail = execution.then(() => {}, () => {});
    if (!signal) return execution;
    return new Promise((resolve, reject) => {
      const abort = () => reject(cancelled());
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      execution.then(value => { signal.removeEventListener('abort', abort); resolve(value); },
        error => { signal.removeEventListener('abort', abort); reject(error); });
    });
  }
}
