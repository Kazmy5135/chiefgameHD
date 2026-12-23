import { Worker } from 'node:worker_threads';

/** 固定几个线程轮流干活。工作脚本收到一条任务就回一条结果；都在忙时 submit 会等，内存里不堆任务。 */
export class WorkerPool<Job, Result> {
  private readonly idle: Worker[];
  private readonly all: readonly Worker[];
  private readonly running = new Set<Promise<void>>();

  /** workerData 是每个线程启动时拿到的公共参数。 */
  constructor(script: URL, size: number, workerData?: unknown) {
    this.all = Array.from({ length: size }, () => new Worker(script, { workerData }));
    this.idle = [...this.all];
  }

  async submit(job: Job, done: (result: Result) => void): Promise<void> {
    while (this.idle.length === 0) await Promise.race(this.running);
    const worker = this.idle.pop()!;
    const task: Promise<void> = this.run(worker, job).then((result) => {
      done(result);
      this.idle.push(worker);
      this.running.delete(task);
    });
    this.running.add(task);
  }

  /** 等手上的都做完。 */
  async settle(): Promise<void> {
    await Promise.all(this.running);
  }

  async close(): Promise<void> {
    await this.settle();
    await Promise.all(this.all.map((worker) => worker.terminate()));
  }

  private run(worker: Worker, job: Job): Promise<Result> {
    return new Promise((resolve, reject) => {
      worker.once('error', reject);
      worker.once('message', (result: Result) => {
        worker.off('error', reject);
        resolve(result);
      });
      worker.postMessage(job);
    });
  }
}
