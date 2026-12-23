import { Worker } from 'node:worker_threads';
import type { RenderJob, RenderResult, RenderSettings } from './renderWorker.ts';

/** 一边模拟一边把算好的帧交给几个线程渲染；都在忙就等，内存里不会堆太多帧。 */
export class RenderPool {
  private readonly idle: Worker[];
  private readonly all: readonly Worker[];
  private readonly running = new Set<Promise<void>>();

  constructor(settings: RenderSettings, size: number) {
    const url = new URL('./renderWorker.ts', import.meta.url);
    this.all = Array.from({ length: size }, () => new Worker(url, { workerData: settings }));
    this.idle = [...this.all];
  }

  async submit(job: RenderJob, done: (result: RenderResult) => void): Promise<void> {
    while (this.idle.length === 0) await Promise.race(this.running);
    const worker = this.idle.pop()!;
    const task: Promise<void> = this.render(worker, job).then((result) => {
      done(result);
      this.idle.push(worker);
      this.running.delete(task);
    });
    this.running.add(task);
  }

  async finish(): Promise<void> {
    await Promise.all(this.running);
    await Promise.all(this.all.map((worker) => worker.terminate()));
  }

  private render(worker: Worker, job: RenderJob): Promise<RenderResult> {
    return new Promise((resolve, reject) => {
      worker.once('error', reject);
      worker.once('message', (result: RenderResult) => {
        worker.off('error', reject);
        resolve(result);
      });
      worker.postMessage(job);
    });
  }
}
