import type { Engine } from '#engine';

export interface LiveReport {
  readonly frames: number;
  /** 最长一次隔了多久才出下一帧，毫秒；和发生在第几毫秒。 */
  readonly worst: number;
  readonly at: number;
  /** 主线程忙一帧要多久，毫秒，平均。不含等显示器的时间。 */
  readonly busy: number;
}

const MAX_ELAPSED = 0.1;

/** 像人玩的时候那样按显示器的节奏播几秒，记下最长的一次停顿。 */
export async function playLive(engine: Engine, seconds: number): Promise<LiveReport> {
  const started = await nextFrame();
  let [previous, worst, at, frames, busy] = [started, 0, 0, 0, 0];
  while (previous - started < seconds * 1000) {
    const begun = performance.now();
    await engine.frameWhenReady(Math.min((begun - previous) / 1000, MAX_ELAPSED));
    busy += performance.now() - begun;
    const now = await nextFrame();
    if (now - previous > worst) [worst, at] = [now - previous, now - started];
    previous = now;
    frames++;
  }
  return { frames, worst, at, busy: busy / frames };
}

function nextFrame(): Promise<number> {
  return new Promise(requestAnimationFrame);
}
