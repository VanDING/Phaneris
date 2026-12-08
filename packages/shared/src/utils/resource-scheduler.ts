interface ScheduledWork<Resource> {
  resources: readonly Resource[];
  signal?: AbortSignal;
  start(): void;
  cancel(): void;
  ready: boolean;
}

/** Runs compatible work together while preserving order between conflicting calls. */
export class ResourceScheduler<Resource> {
  private readonly running = new Set<ScheduledWork<Resource>>();
  private readonly waiting: ScheduledWork<Resource>[] = [];

  constructor(private readonly conflict: (left: Resource, right: Resource) => boolean) {}

  run<T>(resources: readonly Resource[], signal: AbortSignal | undefined, execute: () => Promise<T>, prepare?: () => Promise<void>): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (!resources.length) {
      return Promise.resolve().then(async () => {
        signal?.throwIfAborted();
        await prepare?.();
        signal?.throwIfAborted();
        return execute();
      });
    }
    return new Promise<T>((resolveResult, reject) => {
      const cancel = () => {
        const index = this.waiting.indexOf(job);
        if (index < 0) return; // A running call releases its resources when it settles.
        this.waiting.splice(index, 1);
        signal?.removeEventListener('abort', cancel);
        reject(signal?.reason ?? new Error('Tool execution cancelled'));
        this.drain();
      };
      const job: ScheduledWork<Resource> = {
        resources, signal, cancel, ready: !prepare,
        start: () => {
          signal?.removeEventListener('abort', cancel);
          this.running.add(job);
          void Promise.resolve().then(() => {
            signal?.throwIfAborted();
            return execute();
          }).then(resolveResult, reject).finally(() => {
            this.running.delete(job);
            this.drain();
          });
        },
      };
      signal?.addEventListener('abort', cancel, { once: true });
      this.waiting.push(job);
      if (prepare) void Promise.resolve().then(() => { signal?.throwIfAborted(); return prepare(); }).then(() => {
        job.ready = true;
        this.drain();
      }, error => {
        const index = this.waiting.indexOf(job);
        if (index >= 0) this.waiting.splice(index, 1);
        signal?.removeEventListener('abort', cancel);
        reject(error);
        this.drain();
      });
      this.drain();
    });
  }

  private drain(): void {
    for (let index = 0; index < this.waiting.length;) {
      const job = this.waiting[index]!;
      if (job.signal?.aborted) { job.cancel(); continue; }
      if (!job.ready) { index++; continue; }
      const conflicts = (other: ScheduledWork<Resource>) =>
        job.resources.some(left => other.resources.some(right => this.conflict(left, right)));
      if ([...this.running].some(conflicts) || this.waiting.slice(0, index).some(conflicts)) { index++; continue; }
      this.waiting.splice(index, 1);
      job.start();
    }
  }
}
