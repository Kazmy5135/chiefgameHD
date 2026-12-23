import type { Engine } from '#engine';

/** 实时播放时换一样东西：机位、天气时刻，或者别的什么。 */
export interface LiveStep {
  readonly label: string;
  /** 换完接着播多久，秒。 */
  readonly seconds: number;
  change(): void;
}

export interface LiveReport {
  readonly label: string;
  readonly frames: number;
  /** 最长一次隔了多久才出下一帧，毫秒；和发生在换完以后第几毫秒。 */
  readonly worst: number;
  readonly at: number;
}

const MAX_ELAPSED = 0.1;

/** 像人玩的时候那样按显示器的节奏播，一样样换过去，记下每次换完最长的一次停顿。 */
export async function playLive(engine: Engine, steps: readonly LiveStep[]): Promise<LiveReport[]> {
  const reports: LiveReport[] = [];
  for (const { label, seconds, change } of steps) {
    const started = await nextFrame();
    change();
    let [previous, worst, at, frames] = [started, 0, 0, 0];
    while (previous - started < seconds * 1000) {
      engine.frame(Math.min((performance.now() - previous) / 1000, MAX_ELAPSED));
      const now = await nextFrame();
      if (now - previous > worst) [worst, at] = [now - previous, now - started];
      previous = now;
      frames++;
    }
    reports.push({ label, frames, worst, at });
  }
  return reports;
}

function nextFrame(): Promise<number> {
  return new Promise(requestAnimationFrame);
}
