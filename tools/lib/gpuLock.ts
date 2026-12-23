import { MachineLock } from './machineLock.ts';

/** 整台机器同一时间只允许一个跑 WebGPU 的浏览器；并行的会话在这里排队。 */
export const GPU_LOCK = new MachineLock({ id: 'chiefgame-gpu', label: '显卡', stuckAfterMs: 20 * 60 * 1000 });

/**
 * 排在前面的先写：check 合并前和 main 的检查、试玩，measure 帧率和耗时，
 * review 正式场景的五机位对图，shot 别的截图，recording 录像。等得够久，就和刚来的上一档平级。
 */
export type GpuJob = 'check' | 'measure' | 'review' | 'shot' | 'recording';

/** 排位往后写一小时，就是一小时内来的上一档都排在前面；写多少是固定的，所以谁都不会一直等下去。 */
const HOUR_MS = 60 * 60 * 1000;
const started = Date.now();
const RANKS: Readonly<Record<GpuJob, number>> = {
  check: started - 3 * HOUR_MS,
  measure: started - 2 * HOUR_MS,
  review: started - HOUR_MS,
  shot: started,
  recording: started + HOUR_MS,
};
/** 录像一次最多占这么久。 */
const RECORDING_LIMIT_MS = 5 * 60 * 1000;

/** 占着显卡时问：有没有该排在自己前面的在等。分段的活每做完一段问一次，有就先让出来。 */
export function shouldYieldGpu(job: GpuJob): boolean {
  return GPU_LOCK.line.tickets().some(({ rank }) => rank < RANKS[job]);
}

export async function withGpuLock<T>(work: () => Promise<T>, job: GpuJob = 'shot'): Promise<T> {
  const { result, waited, held } = await GPU_LOCK.use(RANKS[job], work);
  console.log(`等显卡 ${toSeconds(waited)} 秒，占用 ${toSeconds(held)} 秒`);
  if (job === 'recording' && held > RECORDING_LIMIT_MS)
    console.error('录像一次占显卡超过了 5 分钟，下次把 --seconds 或 --show 拆短');
  return result;
}

function toSeconds(ms: number): string {
  return (ms / 1000).toFixed(0);
}
