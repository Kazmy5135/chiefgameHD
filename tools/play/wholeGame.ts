import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright-core';
import sharp from 'sharp';

/** 每隔几秒停下来看一眼画面。 */
const LOOK_EVERY = 5;
/** 打不完也跑到这么久为止，秒。 */
const LONGEST = 330;
/** 0–255。对比低于它说明画面全黑或糊成一片。 */
const MIN_CONTRAST = 8;
/** 亮到发白的像素占到这么多，就是整屏过曝；晴天的天空也远不到。 */
const MAX_WHITE = 0.35;
const WHITE = 245;
/** 一局里一定要走过的几段。 */
const MUST_REACH = ['king', 'haul'];

interface Pace {
  readonly frames: number;
  readonly seconds: number;
  readonly worst: number;
}

interface Slice extends Pace {
  readonly stage: string;
  readonly mode: string;
  readonly state: string;
}

/** 自动试玩从推门打到结账，一路数帧、看画面。返回哪里有毛病，和每一段的帧率。 */
export async function playWholeGame(
  page: Page,
  images: string,
): Promise<{ problems: string[]; report: string[] }> {
  const problems: string[] = [];
  const paces = new Map<string, Pace>();
  let slice: Slice;
  let played = 0;
  do {
    slice = await page.evaluate(watchPace, LOOK_EVERY);
    played += LOOK_EVERY;
    paces.set(slice.stage, join(paces.get(slice.stage), slice));
    const seen = await lookAt(page, images, `${String(played).padStart(3, '0')}_${slice.stage}`);
    problems.push(...seen.map((problem) => `${problem}（${slice.state}）`));
  } while (slice.mode !== 'settled' && played < LONGEST && problems.length === 0);

  const missed = MUST_REACH.filter((stage) => !paces.has(stage));
  if (missed.length > 0 && problems.length === 0)
    problems.push(`没走到 ${missed.join('、')}：${slice.state}`);
  const report = [...paces].map(
    ([stage, { frames, seconds, worst }]) =>
      `  ${stage}：平均每秒 ${(frames / seconds).toFixed(0)} 帧，最长一帧 ${worst.toFixed(0)} 毫秒`,
  );
  return { problems, report: [...report, `  玩了 ${played} 秒，停在：${slice.state}`] };
}

/** 截一张存下来，看有没有盖着报错、是不是全黑或者整屏发白。 */
export async function lookAt(page: Page, images: string, name: string): Promise<string[]> {
  const problems: string[] = [];
  if (await page.isVisible('#loading.failed'))
    problems.push((await page.textContent('#loading-status')) ?? '载入失败');
  const image = await page.screenshot({ type: 'jpeg', quality: 85 });
  await mkdir(images, { recursive: true });
  await writeFile(path.join(images, `${name}.jpg`), image);
  const grey = sharp(image).greyscale();
  const { channels } = await grey.stats();
  if (channels[0].stdev < MIN_CONTRAST) problems.push(`${name} 几乎全黑或糊成一片`);
  const pixels = await grey.resize(160, 90).raw().toBuffer();
  const white = pixels.filter((value) => value >= WHITE).length / pixels.length;
  if (white > MAX_WHITE) problems.push(`${name} 有 ${(white * 100).toFixed(0)}% 的画面发白`);
  return problems;
}

function join(before: Pace | undefined, { frames, seconds, worst }: Pace): Pace {
  if (!before) return { frames, seconds, worst };
  return {
    frames: before.frames + frames,
    seconds: before.seconds + seconds,
    worst: Math.max(before.worst, worst),
  };
}

/** 在页面里数几秒的帧。截图会卡一下，所以截图的时候不数。 */
async function watchPace(seconds: number): Promise<Slice> {
  const nextFrame = (): Promise<number> => new Promise(requestAnimationFrame);
  const started = await nextFrame();
  let [previous, worst, frames] = [started, 0, 0];
  while (previous - started < seconds * 1000) {
    const now = await nextFrame();
    worst = Math.max(worst, now - previous);
    previous = now;
    frames++;
  }
  const { mode, stage, objective, deaths, elapsed } = window.playSession!.state;
  const state = `${mode}，在 ${stage}，要做 ${objective}，倒了 ${deaths} 次，局里 ${elapsed.toFixed(0)} 秒`;
  return { frames, worst, seconds: (previous - started) / 1000, stage, mode, state };
}
