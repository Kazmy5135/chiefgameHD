/**
 * 录一段连续画面，看动态用。例：
 *   node tools/vfx/record.ts --scene scald_blockout --shot 01_dry --weather 20 --seconds 6
 * 输出到 output/：<场景>_<机位>_t<时刻>.mp4，外加一张从头到尾等间隔取帧的拼图。需要 ffmpeg。
 * 每帧固定走 1/60 秒，和机器快慢无关；所以录像流畅不代表实机够快，耗时看 pnpm measure。
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { Page } from 'playwright-core';
import { captureShot, requireHardwareAdapter, requireNoErrors, withScenePage } from '../lib/page.ts';
import { ROOT } from '../lib/paths.ts';
import { VideoWriter } from '../lib/video.ts';

const FRAMES_PER_SECOND = 30;
const STEPS_PER_FRAME = 2;
/** 每次从页面取回多少帧；一帧一趟太慢。 */
const BATCH = 15;

const { values } = parseArgs({
  options: {
    scene: { type: 'string', default: 'test_bench' },
    shot: { type: 'string', default: 'hero' },
    weather: { type: 'string', default: '20' },
    seconds: { type: 'string', default: '6' },
    quality: { type: 'string', default: 'high' },
    size: { type: 'string', default: '1920x1080' },
    /** 换一套模型看，名字见 content/model_sets/。 */
    models: { type: 'string' },
    out: { type: 'string', default: path.join(ROOT, 'output') },
  },
});
const [width, height] = values.size.split('x').map(Number);
const { scene, shot, quality, models, out } = values;
const weatherTime = Number(values.weather);

const recordShot = async (page: Page): Promise<VideoWriter> => {
  console.log(`显卡：${await requireHardwareAdapter(page)}`);
  await captureShot(page, { shot, weatherTime, width, height });
  const video = await record(page);
  await requireNoErrors(page);
  return video;
};
const video = await withScenePage({ scene, quality, models, seed: 1 }, recordShot, 'recording');
// 压完视频、拼图不用显卡，让给别人以后再等
console.log((await video.finish()).join('\n'));

async function record(page: Page): Promise<VideoWriter> {
  await mkdir(out, { recursive: true });
  const name = path.join(out, `${scene}_${shot}_t${values.weather}`);
  const total = Math.round(Number(values.seconds) * FRAMES_PER_SECOND);
  const video = new VideoWriter({ name, framesPerSecond: FRAMES_PER_SECOND, totalFrames: total });
  for (let start = 0; start < total; start += BATCH) {
    const count = Math.min(BATCH, total - start);
    const images = await page.evaluate(playFrames, { count, steps: STEPS_PER_FRAME });
    for (const image of images) await video.write(image);
  }
  return video;
}

/** 在页面里跑。画布内容只在渲染它的那个任务里取得到，所以 measure 一返回 Promise 就取图。 */
async function playFrames({ count, steps }: { count: number; steps: number }): Promise<string[]> {
  const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
  const images: string[] = [];
  for (let i = 0; i < count * steps; i++) {
    const isDone = window.automation!.measure(1);
    if (i % steps === steps - 1) images.push(canvas.toDataURL('image/jpeg', 0.95));
    await isDone;
  }
  return images;
}
