import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { WaitingLine } from './waitingLine.ts';

/** 整台机器同一时间只允许一个跑 WebGPU 的浏览器；并行的会话在这里排队。 */
const LOCK_DIRECTORY = path.join(tmpdir(), 'chiefgame-gpu.lock');
const OWNER_FILE = path.join(LOCK_DIRECTORY, 'pid');
const POLL_MS = 500;
/** 同一个进程占着显卡这么久不放，多半是卡死了。排队多久都不算超时，前面的在往前走就行。 */
const STUCK_MS = 20 * 60 * 1000;

const QUEUE_DIRECTORY = path.join(tmpdir(), 'chiefgame-gpu.queue');
const started = Date.now();

/**
 * 排在前面的先写：check 合并前和 main 的检查，review 正式场景的五机位对图（大家照它调颜色），
 * shot 别的截图和测量，recording 录像。
 */
export type GpuJob = 'check' | 'review' | 'shot' | 'recording';

/** 排位往后写一小时，就是一小时内来的上一档都排在前面；写多少是固定的，所以谁都不会一直等下去。 */
const HOUR_MS = 60 * 60 * 1000;
const RANKS: Readonly<Record<GpuJob, number>> = {
  check: started - 2 * HOUR_MS,
  review: started - HOUR_MS,
  shot: started,
  recording: started + HOUR_MS,
};
/** 录像一次最多占这么久。 */
const RECORDING_LIMIT_MS = 5 * 60 * 1000;

function lineFor(job: GpuJob): WaitingLine {
  return new WaitingLine(QUEUE_DIRECTORY, isAlive, RANKS[job]);
}

/** 占着显卡时问：有没有该排在自己前面的在等。分段的活每做完一段问一次，有就先让出来。 */
export function shouldYieldGpu(job: GpuJob): boolean {
  return lineFor(job).countAhead() > 0;
}

export async function withGpuLock<T>(work: () => Promise<T>, job: GpuJob = 'shot'): Promise<T> {
  const release = (): void => rmSync(LOCK_DIRECTORY, { recursive: true, force: true });
  const joined = Date.now();
  await acquire(lineFor(job));
  const acquired = Date.now();
  const releaseAndQuit = (): never => {
    release();
    process.exit(130);
  };
  process.once('SIGINT', releaseAndQuit);
  try {
    return await work();
  } finally {
    process.off('SIGINT', releaseAndQuit);
    release();
    const held = Date.now() - acquired;
    console.log(`等显卡 ${toSeconds(acquired - joined)} 秒，占用 ${toSeconds(held)} 秒`);
    if (job === 'recording' && held > RECORDING_LIMIT_MS)
      console.error('录像一次占显卡超过了 5 分钟，下次把 --seconds 或 --show 拆短');
  }
}

async function acquire(line: WaitingLine): Promise<void> {
  const leave = line.join();
  try {
    let owner = readOwner();
    let ownerSince = Date.now();
    let announced: number | undefined;
    for (;;) {
      const ahead = line.countAhead();
      if (ahead === 0 && tryLock()) return;
      const current = readOwner();
      if (current !== owner) [owner, ownerSince] = [current, Date.now()];
      if (Date.now() - ownerSince > STUCK_MS)
        throw new Error(`进程 ${owner} 占着显卡超过 ${STUCK_MS / 60_000} 分钟没放，去看看它是不是卡死了`);
      if (announced !== ahead)
        console.log(`显卡正被别的检查占用（进程 ${owner}），前面还有 ${ahead} 个在排队`);
      announced = ahead;
      await sleep(POLL_MS);
    }
  } finally {
    leave();
  }
}

function toSeconds(ms: number): string {
  return (ms / 1000).toFixed(0);
}

function tryLock(): boolean {
  try {
    // 建目录是原子操作，两个进程不会同时成功
    mkdirSync(LOCK_DIRECTORY);
    writeFileSync(OWNER_FILE, String(process.pid));
    return true;
  } catch {
    const owner = readOwner();
    if (owner !== undefined && !isAlive(owner)) rmSync(LOCK_DIRECTORY, { recursive: true, force: true });
    return false;
  }
}

/** 刚建好目录还没写进程号时返回 undefined。 */
function readOwner(): number | undefined {
  try {
    return Number(readFileSync(OWNER_FILE, 'utf8')) || undefined;
  } catch {
    return undefined;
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
