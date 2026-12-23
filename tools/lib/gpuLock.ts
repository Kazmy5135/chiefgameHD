import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { WaitingLine } from './waitingLine.ts';

/** 整台机器同一时间只允许一个跑 WebGPU 的浏览器；并行的会话在这里排队。 */
const LOCK_DIRECTORY = path.join(tmpdir(), 'chiefgame-gpu.lock');
const OWNER_FILE = path.join(LOCK_DIRECTORY, 'pid');
const POLL_MS = 500;
const WAIT_LIMIT_MS = 30 * 60 * 1000;
/** 长活最多让晚来多久的短活插到前面。 */
const LONG_JOB_PATIENCE_MS = 10 * 60 * 1000;

const QUEUE_DIRECTORY = path.join(tmpdir(), 'chiefgame-gpu.queue');
const started = Date.now();

/** short：一两分钟内做完，先到先得。long：录像这类，给短活让位。 */
export type GpuJob = 'short' | 'long';

const LINES: Readonly<Record<GpuJob, WaitingLine>> = {
  short: new WaitingLine(QUEUE_DIRECTORY, isAlive, started),
  long: new WaitingLine(QUEUE_DIRECTORY, isAlive, started + LONG_JOB_PATIENCE_MS),
};

/** 占着显卡时问：有没有该排在自己前面的在等。长活每做完一段问一次，有就先让出来。 */
export function shouldYieldGpu(job: GpuJob): boolean {
  return LINES[job].countAhead() > 0;
}

export async function withGpuLock<T>(work: () => Promise<T>, job: GpuJob = 'short'): Promise<T> {
  const release = (): void => rmSync(LOCK_DIRECTORY, { recursive: true, force: true });
  await acquire(LINES[job]);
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
  }
}

async function acquire(line: WaitingLine): Promise<void> {
  const leave = line.join();
  try {
    const deadline = Date.now() + WAIT_LIMIT_MS;
    let announced: number | undefined;
    for (;;) {
      const ahead = line.countAhead();
      if (ahead === 0 && tryLock()) return;
      if (Date.now() > deadline)
        throw new Error(`等显卡超过 ${WAIT_LIMIT_MS / 60_000} 分钟，占用者进程号 ${readOwner()}`);
      if (announced !== ahead)
        console.log(`显卡正被别的检查占用（进程 ${readOwner()}），前面还有 ${ahead} 个在排队`);
      announced = ahead;
      await sleep(POLL_MS);
    }
  } finally {
    leave();
  }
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
