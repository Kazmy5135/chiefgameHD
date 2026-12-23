/**
 * 用真显卡录展台上的怪，一个动作一个文件。例：
 *   node tools/creatures/record.ts --creature old_boiler --show 走路,漏热灰 --seconds 6 --models _sculta
 * 动作写清单里的中文名、动作名、状态名都行；省略 --show 就把清单录一遍。
 * 省略 --seconds 就录到这个动作演完收住。显卡大家排队用：先用 strip.ts 看好，定了再录。
 * 输出到 output/clips/：视频，和一张等间隔取帧的拼图。需要 ffmpeg。每帧走固定的时间，流不流畅和机器无关。
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { ClipRequest } from '../../src/app/automation.ts';
import { listExhibits } from '../../src/plugins/creatures/index.ts';
import { readContent } from '../lib/content.ts';
import { requireHardwareAdapter, requireNoErrors, withScenePageInTurns } from '../lib/page.ts';
import { ROOT } from '../lib/paths.ts';
import { VideoWriter } from '../lib/video.ts';

const FRAMES_PER_SECOND = 30;

const { values } = parseArgs({
  options: {
    creature: { type: 'string', default: 'kettle_crab' },
    show: { type: 'string' },
    scene: { type: 'string' },
    weather: { type: 'string' },
    models: { type: 'string' },
    quality: { type: 'string', default: 'high' },
    seconds: { type: 'string' },
    size: { type: 'string', default: '1280x720' },
    yaw: { type: 'string', default: '35' },
    pitch: { type: 'string', default: '10' },
    zoom: { type: 'string', default: '1' },
    out: { type: 'string', default: path.join(ROOT, 'output/clips') },
  },
});
const { creature, quality, models, out } = values;
const [width, height] = values.size.split('x').map(Number);
const view = { yaw: Number(values.yaw), pitch: Number(values.pitch), zoom: Number(values.zoom) };
const listed = listExhibits(readContent()).find(({ id }) => id === creature);
const scene = values.scene ?? listed?.scene ?? 'creature_stage';
const shows = values.show?.split(',') ?? listed?.items.map(({ label }) => label) ?? [];

await mkdir(out, { recursive: true });
const videos: Promise<string[]>[] = [];
await withScenePageInTurns({ scene, quality, models, seed: 1 }, shows, async (page, show) => {
  await requireHardwareAdapter(page);
  const own = listed?.items.find(({ label, exhibit }) => label === show || exhibit.show === show);
  const totalFrames = Math.round(Number(values.seconds ?? own?.seconds ?? 6) * FRAMES_PER_SECOND);
  const weatherTime = values.weather === undefined ? undefined : Number(values.weather);
  const request: ClipRequest = { weatherTime, width, height, exhibit: { creature, show, ...view } };
  await page.evaluate((options) => window.automation!.startClip(options), request);
  const name = path.join(out, [creature, models?.replace(/^_/, ''), show].filter(Boolean).join('-'));
  const video = new VideoWriter({ name, framesPerSecond: FRAMES_PER_SECOND, totalFrames });
  for (let i = 0; i < totalFrames; i++) {
    const elapsed = 1 / FRAMES_PER_SECOND;
    await video.write(await page.evaluate((dt) => window.automation!.nextFrame(dt), elapsed));
  }
  videos.push(video.finish());
  await requireNoErrors(page);
});
// 压完视频、拼图不用显卡，让给别人以后再等
for (const files of await Promise.all(videos)) console.log(files.join('\n'));
