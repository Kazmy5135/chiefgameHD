/**
 * 录一段视频，用真显卡逐帧画，快慢和机器无关。要装 ffmpeg。例：
 *   pnpm record --exhibit old_boiler:drum_walk,drum_grope_l --seconds 6 --models _sculta
 *   pnpm record --scene scald_eaves --shot 01_dry --weather 40 --seconds 10
 * --exhibit 是「怪:动作,动作」，动作写中文名、动作名都行，默认在 creature_stage 里录，一个动作一个文件。
 * 输出到 output/clips/。
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { Page } from 'playwright-core';
import type { ClipRequest } from '../src/app/automation.ts';
import { requireHardwareAdapter, requireNoErrors, withScenePage } from './lib/page.ts';
import { ROOT } from './lib/paths.ts';

const { values } = parseArgs({
  options: {
    exhibit: { type: 'string' },
    scene: { type: 'string', default: 'creature_stage' },
    shot: { type: 'string', default: 'medium' },
    weather: { type: 'string' },
    models: { type: 'string' },
    quality: { type: 'string', default: 'high' },
    seconds: { type: 'string', default: '6' },
    fps: { type: 'string', default: '30' },
    size: { type: 'string', default: '1280x720' },
    yaw: { type: 'string', default: '35' },
    pitch: { type: 'string', default: '10' },
    zoom: { type: 'string', default: '1' },
    out: { type: 'string', default: path.join(ROOT, 'output/clips') },
  },
});
const [width, height] = values.size.split('x').map(Number);
const fps = Number(values.fps);
const frames = Math.round(Number(values.seconds) * fps);
const base = {
  shot: values.shot,
  weatherTime: values.weather === undefined ? undefined : Number(values.weather),
  width,
  height,
};

const [creature, shows = ''] = values.exhibit?.split(':') ?? [];
const angle = { yaw: Number(values.yaw), pitch: Number(values.pitch), zoom: Number(values.zoom) };
const clips: { name: string; request: ClipRequest }[] = creature
  ? shows.split(',').map((show) => ({
      name: [creature, values.models?.replace(/^_/, ''), show, `y${values.yaw}`].filter(Boolean).join('-'),
      request: { ...base, exhibit: { creature, show, ...angle } },
    }))
  : [{ name: `${values.scene}-${values.shot}`, request: base }];

const { scene, quality, models } = values;
await mkdir(values.out, { recursive: true });
await withScenePage({ scene, quality, models, seed: 1 }, async (page) => {
  console.log(`显卡：${await requireHardwareAdapter(page)}`);
  for (const { name, request } of clips) {
    const file = path.join(values.out, `${name}.mp4`);
    await page.evaluate((options) => window.automation!.startClip(options), request);
    await encode(page, file);
    console.log(file);
  }
  await requireNoErrors(page);
});

/** 一帧帧喂给 ffmpeg，不落中间文件。 */
async function encode(page: Page, file: string): Promise<void> {
  const input = ['-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', '-'];
  const output = ['-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file];
  const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...input, ...output], {
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  const finished = once(ffmpeg, 'close');
  for (let i = 0; i < frames; i++) {
    const url = await page.evaluate((elapsed) => window.automation!.nextFrame(elapsed), 1 / fps);
    if (!ffmpeg.stdin.write(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')))
      await once(ffmpeg.stdin, 'drain');
  }
  ffmpeg.stdin.end();
  const [code] = (await finished) as [number];
  if (code !== 0) throw new Error(`ffmpeg 没有写成 ${file}，退出码 ${code}`);
}
