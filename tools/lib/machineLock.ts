import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { describeProcess, WaitingLine } from './waitingLine.ts';

const POLL_MS = 500;

export interface MachineLockOptions {
  /** 临时目录里的文件名前缀。 */
  readonly id: string;
  /** 打印时怎么称呼占着的东西。 */
  readonly label: string;
  /** 同一个进程占这么久不放，多半是卡死了。排队多久都不算超时，前面的在往前走就行。 */
  readonly stuckAfterMs: number;
  /** 最多几个进程同时用，默认一个。 */
  readonly slots?: number;
}

/** 整台机器同一时间只给几个进程用的东西，别的按排位等着。各工作树共用。 */
export class MachineLock {
  /** 在等的人。 */
  readonly line: WaitingLine;
  private readonly options: MachineLockOptions;
  private readonly slots: readonly Slot[];

  constructor(options: MachineLockOptions) {
    const { id, slots = 1 } = options;
    this.options = options;
    this.line = new WaitingLine(path.join(tmpdir(), `${id}.queue`), isAlive);
    this.slots = Array.from({ length: slots }, (_, i) => {
      const name = i === 0 ? id : `${id}-${i + 1}`;
      return new Slot(path.join(tmpdir(), `${name}.lock`));
    });
  }

  /** 正在用的进程。 */
  get owners(): number[] {
    return this.slots.map(({ owner }) => owner).filter((owner) => owner !== undefined);
  }

  /** 等到了就做，做完放开。返回结果和等了多久、占了多久，毫秒。 */
  async use<T>(rank: number, work: () => Promise<T>): Promise<{ result: T; waited: number; held: number }> {
    const joined = Date.now();
    const slot = await this.acquire(rank);
    const acquired = Date.now();
    const releaseAndQuit = (): never => {
      slot.release();
      process.exit(130);
    };
    process.once('SIGINT', releaseAndQuit);
    try {
      const result = await work();
      return { result, waited: acquired - joined, held: Date.now() - acquired };
    } finally {
      process.off('SIGINT', releaseAndQuit);
      slot.release();
    }
  }

  /** 等到了就一直占着，进程结束才放。 */
  async hold(rank: number): Promise<void> {
    const slot = await this.acquire(rank);
    process.once('exit', () => slot.release());
  }

  private async acquire(rank: number): Promise<Slot> {
    const { label, stuckAfterMs } = this.options;
    this.line.join(rank, describeProcess());
    try {
      let owners = this.owners.join('、');
      let since = Date.now();
      let announced: number | undefined;
      for (;;) {
        const ahead = this.line.countAhead();
        if (ahead === undefined)
          throw new Error(`不排${label}了：票被撤下，或者同一个目录里又排了一次同样的命令，只做最新的那次`);
        const slot = ahead === 0 && this.slots.find((candidate) => candidate.take());
        if (slot) return slot;
        const current = this.owners.join('、');
        if (current !== owners) [owners, since] = [current, Date.now()];
        if (Date.now() - since > stuckAfterMs)
          throw new Error(
            `进程 ${owners} 占着${label}超过 ${stuckAfterMs / 60_000} 分钟没放，去看看它是不是卡死了`,
          );
        if (announced !== ahead)
          console.log(`${label}正被别人占用（进程 ${owners}），前面还有 ${ahead} 个在排队`);
        announced = ahead;
        await sleep(POLL_MS);
      }
    } finally {
      this.line.leave();
    }
  }
}

/** 一个位子。占着就是有这个目录，里面写着谁占的。 */
class Slot {
  private readonly directory: string;
  private readonly ownerFile: string;

  constructor(directory: string) {
    this.directory = directory;
    this.ownerFile = path.join(directory, 'pid');
  }

  take(): boolean {
    try {
      // 建目录是原子操作，两个进程不会同时成功
      mkdirSync(this.directory);
      writeFileSync(this.ownerFile, String(process.pid));
      return true;
    } catch {
      const { owner } = this;
      if (owner !== undefined && !isAlive(owner)) this.release();
      return false;
    }
  }

  release(): void {
    rmSync(this.directory, { recursive: true, force: true });
  }

  /** 没人占，或者刚建好目录还没写进程号时，返回 undefined。 */
  get owner(): number | undefined {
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
