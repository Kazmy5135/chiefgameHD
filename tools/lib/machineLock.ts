import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { WaitingLine } from './waitingLine.ts';

const POLL_MS = 500;

export interface MachineLockOptions {
  /** 临时目录里的文件名前缀。 */
  readonly id: string;
  /** 打印时怎么称呼占着的东西。 */
  readonly label: string;
  /** 同一个进程占这么久不放，多半是卡死了。排队多久都不算超时，前面的在往前走就行。 */
  readonly stuckAfterMs: number;
}

/** 整台机器同一时间只给一个进程用的东西，别的按排位等着。各工作树共用。 */
export class MachineLock {
  private readonly options: MachineLockOptions;
  private readonly directory: string;
  private readonly ownerFile: string;
  private readonly queue: string;

  constructor(options: MachineLockOptions) {
    this.options = options;
    this.directory = path.join(tmpdir(), `${options.id}.lock`);
    this.ownerFile = path.join(this.directory, 'pid');
    this.queue = path.join(tmpdir(), `${options.id}.queue`);
  }

  /** 排位在 rank 前面的还有几个。 */
  countAhead(rank: number): number {
    return this.lineFor(rank).countAhead();
  }

  /** 等到了就做，做完放开。返回结果和等了多久、占了多久，毫秒。 */
  async use<T>(rank: number, work: () => Promise<T>): Promise<{ result: T; waited: number; held: number }> {
    const joined = Date.now();
    await this.acquire(this.lineFor(rank));
    const acquired = Date.now();
    const releaseAndQuit = (): never => {
      this.release();
      process.exit(130);
    };
    process.once('SIGINT', releaseAndQuit);
    try {
      const result = await work();
      return { result, waited: acquired - joined, held: Date.now() - acquired };
    } finally {
      process.off('SIGINT', releaseAndQuit);
      this.release();
    }
  }

  private lineFor(rank: number): WaitingLine {
    return new WaitingLine(this.queue, isAlive, rank);
  }

  private async acquire(line: WaitingLine): Promise<void> {
    const { label, stuckAfterMs } = this.options;
    const leave = line.join();
    try {
      let owner = this.readOwner();
      let ownerSince = Date.now();
      let announced: number | undefined;
      for (;;) {
        const ahead = line.countAhead();
        if (ahead === 0 && this.tryLock()) return;
        const current = this.readOwner();
        if (current !== owner) [owner, ownerSince] = [current, Date.now()];
        if (Date.now() - ownerSince > stuckAfterMs)
          throw new Error(
            `进程 ${owner} 占着${label}超过 ${stuckAfterMs / 60_000} 分钟没放，去看看它是不是卡死了`,
          );
        if (announced !== ahead)
          console.log(`${label}正被别人占用（进程 ${owner}），前面还有 ${ahead} 个在排队`);
        announced = ahead;
        await sleep(POLL_MS);
      }
    } finally {
      leave();
    }
  }

  private tryLock(): boolean {
    try {
      // 建目录是原子操作，两个进程不会同时成功
      mkdirSync(this.directory);
      writeFileSync(this.ownerFile, String(process.pid));
      return true;
    } catch {
      const owner = this.readOwner();
      if (owner !== undefined && !isAlive(owner)) this.release();
      return false;
    }
  }

  private release(): void {
    rmSync(this.directory, { recursive: true, force: true });
  }

  /** 刚建好目录还没写进程号时返回 undefined。 */
  private readOwner(): number | undefined {
    try {
      return Number(readFileSync(this.ownerFile, 'utf8')) || undefined;
    } catch {
      return undefined;
    }
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
