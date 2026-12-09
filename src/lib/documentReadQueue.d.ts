export class DocumentReadQueue {
  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T>;
}
