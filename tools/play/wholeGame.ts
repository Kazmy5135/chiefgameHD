import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright-core';
import sharp from 'sharp';
import { describeBlackout, describeWhiteout } from './brightness.ts';

/** 每隔几秒停下来看一眼画面。 */
const LOOK_EVERY = 5;
/** 打不完也跑到这么久为止，秒。旧王至少要拽两次，顺的话五六分钟到结账。 */
const LONGEST = 480;
/** 0–255。对比低于它说明画面全黑或糊成一片。 */
const MIN_CONTRAST = 8;
/** 再怎么不顺，也一定要走到的一段。打不到结账只在报告里说：输赢看运气，不算毛病。 */
const MUST_REACH = 'king';
/** 一帧超过它就看得出卡，毫秒。 */
const HITCH_MS = 50;
const PACE_OPTIONS = { seconds: LOOK_EVERY, hitchMs: HITCH_MS, settleFrames: 5 };

interface Pace {
  readonly frames: number;
  readonly seconds: number;
  readonly worst: number;
  /** 最慢的几秒里每秒多少帧；平均会把一小段慢的盖住。 */
  readonly slowest: number;
  /** 看得出卡的帧，每条是「局里第几秒 多少毫秒」。 */
  readonly hitches: readonly string[];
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
    slice = await page.evaluate(watchPace, PACE_OPTIONS);
    played += LOOK_EVERY;
    paces.set(slice.stage, join(paces.get(slice.stage), slice));
    const seen = await lookAt(page, images, `${String(played).padStart(3, '0')}_${slice.stage}`);
    problems.push(...seen.map((problem) => `${problem}（${slice.state}）`));
  } while (slice.mode !== 'settled' && played < LONGEST && problems.length === 0);

  if (!paces.has(MUST_REACH) && problems.length === 0) problems.push(`没走到旧王跟前：${slice.state}`);
  const report = [...paces].map(
    ([stage, { frames, seconds, worst, slowest, hitches }]) =>
      `  ${stage}：平均每秒 ${(frames / seconds).toFixed(0)} 帧，最慢的 ${LOOK_EVERY} 秒 ${slowest.toFixed(0)} 帧，` +
      `最长一帧 ${worst.toFixed(0)} 毫秒，` +
      `超过 ${HITCH_MS} 毫秒的 ${hitches.length} 次：${hitches.join('，') || '无'}`,
  );
  return { problems, report: [...report, `  玩了 ${played} 秒，停在：${slice.state}`] };
}

/** 截一张存下来，看有没有盖着报错、是不是全黑或者整屏发白。mustBeLit：人站着，画面不该盖黑幕。 */
export async function lookAt(
  page: Page,
  images: string,
  name: string,
  { mustBeLit = false } = {},
): Promise<string[]> {
  const problems: string[] = [];
  if (await page.isVisible('#loading.failed'))
    problems.push((await page.textContent('#loading-status')) ?? '载入失败');
  const image = await page.screenshot({ type: 'jpeg', quality: 85 });
  await mkdir(images, { recursive: true });
  await writeFile(path.join(images, `${name}.jpg`), image);
  const { channels } = await sharp(image).greyscale().stats();
  if (channels[0].stdev < MIN_CONTRAST) problems.push(`${name} 几乎全黑或糊成一片`);
  const flaws = [await describeWhiteout(image), mustBeLit ? await describeBlackout(image) : undefined];
  for (const flaw of flaws) if (flaw) problems.push(`${name}：${flaw}`);
  return problems;
}

function join(before: Pace | undefined, { frames, seconds, worst, slowest, hitches }: Pace): Pace {
  if (!before) return { frames, seconds, worst, slowest, hitches };
  return {
    frames: before.frames + frames,
    seconds: before.seconds + seconds,
    worst: Math.max(before.worst, worst),
    slowest: Math.min(before.slowest, slowest),
    hitches: [...before.hitches, ...hitches],
  };
}

/** 在页面里数几秒的帧。截图会卡住页面，截图时和刚截完的几帧不数，免得算成游戏卡。 */
async function watchPace({ seconds, hitchMs, settleFrames }: typeof PACE_OPTIONS): Promise<Slice> {
  const nextFrame = (): Promise<number> => new Promise(requestAnimationFrame);
  for (let i = 0; i < settleFrames; i++) await nextFrame();
  const started = await nextFrame();
  const hitches: string[] = [];
  let [previous, worst, frames] = [started, 0, 0];
  while (previous - started < seconds * 1000) {
    const now = await nextFrame();
    const took = now - previous;
    worst = Math.max(worst, took);
    // 两帧之间隔的是整数个 16.7 毫秒，三个就是 50，放宽一点免得擦边也算
    if (took > hitchMs + 5)
      hitches.push(`${window.playSession!.state.elapsed.toFixed(1)} 秒 ${took.toFixed(0)}`);
    previous = now;
    frames++;
  }
  const { mode, stage, objective, deaths, elapsed } = window.playSession!.state;
  const state = `${mode}，在 ${stage}，要做 ${objective}，倒了 ${deaths} 次，局里 ${elapsed.toFixed(0)} 秒`;
  const took = (previous - started) / 1000;
  return { frames, worst, hitches, seconds: took, slowest: frames / took, stage, mode, state };
}
