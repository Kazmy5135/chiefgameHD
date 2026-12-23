/**
 * 录一段连续画面，看动态用。例：
 *   node tools/vfx/record.ts --scene scald_blockout --shot 01_dry --weather 20 --seconds 6
 * 输出到 output/：<场景>_<机位>_t<时刻>.mp4，外加一张从头到尾等间隔取帧的拼图。需要 ffmpeg。
 * 每帧固定走 1/60 秒，和机器快慢无关；所以录像流畅不代表实机够快，耗时看 --profile。
 */
import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Writable } from 'node:stream';
import { parseArgs } from 'node:util';
import type { Page } from 'playwright-core';
import sharp from 'sharp';
import { captureShot, requireHardwareAdapter, requireNoErrors, withScenePage } from '../lib/page.ts';
import { ROOT } from '../lib/paths.ts';

const FRAMES_PER_SECOND = 30;
const STEPS_PER_FRAME = 2;
/** 每次从页面取回多少帧；一帧一趟太慢。 */
const BATCH = 15;
const SHEET_COLUMNS = 3;
const SHEET_CELLS = 9;
const SHEET_CELL_WIDTH = 640;

const { values } = parseArgs({
  options: {
    scene: { type: 'string', default: 'test_bench' },
    shot: { type: 'string', default: 'hero' },
    weather: { type: 'string', default: '20' },
    seconds: { type: 'string', default: '6' },
    quality: { type: 'string', default: 'high' },
    size: { type: 'string', default: '1920x1080' },
    out: { type: 'string', default: path.join(ROOT, 'output') },
    /** 只量逐 pass 耗时，不录像。 */
    profile: { type: 'boolean', default: false },
  },
});
const [width, height] = values.size.split('x').map(Number);
const { scene, shot, quality, out } = values;
const weatherTime = Number(values.weather);

await withScenePage({ scene, quality, seed: 1 }, async (page) => {
  console.log(`显卡：${await requireHardwareAdapter(page)}`);
  await captureShot(page, { shot, weatherTime, width, height });
  if (values.profile) await profile(page);
  else await record(page);
  await requireNoErrors(page);
});

async function record(page: Page): Promise<void> {
  await mkdir(out, { recursive: true });
  const name = path.join(out, `${scene}_${shot}_t${values.weather}`);
  const total = Math.round(Number(values.seconds) * FRAMES_PER_SECOND);
  const encoder = spawnEncoder(`${name}.mp4`);
  const kept: Buffer[] = [];
  for (let start = 0; start < total; start += BATCH) {
    const count = Math.min(BATCH, total - start);
    const images = await page.evaluate(playFrames, { count, steps: STEPS_PER_FRAME });
    for (const [i, image] of images.entries()) {
      const frame = Buffer.from(image.slice(image.indexOf(',') + 1), 'base64');
      if (!encoder.stdin.write(frame)) await new Promise((resolve) => encoder.stdin.once('drain', resolve));
      if ((start + i) % Math.ceil(total / SHEET_CELLS) === 0) kept.push(frame);
    }
  }
  encoder.stdin.end();
  const code = await new Promise((resolve) => encoder.once('close', resolve));
  if (code !== 0) throw new Error(`ffmpeg 退出码 ${code}`);
  await writeContactSheet(`${name}_sheet.png`, kept);
  console.log(`${name}.mp4\n${name}_sheet.png`);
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

function spawnEncoder(file: string): ChildProcessByStdio<Writable, null, null> {
  const input = ['-f', 'image2pipe', '-framerate', String(FRAMES_PER_SECOND), '-c:v', 'mjpeg', '-i', '-'];
  const output = ['-c:v', 'libx264', '-crf', '17', '-preset', 'fast', '-threads', '4', '-pix_fmt', 'yuv420p'];
  return spawn('ffmpeg', ['-loglevel', 'error', '-y', ...input, ...output, file], {
    stdio: ['pipe', 'inherit', 'inherit'],
  });
}

async function writeContactSheet(file: string, frames: readonly Buffer[]): Promise<void> {
  const cellHeight = Math.round((SHEET_CELL_WIDTH * height) / width);
  const cells = await Promise.all(
    frames.map((frame) => sharp(frame).resize(SHEET_CELL_WIDTH, cellHeight).toBuffer()),
  );
  const rows = Math.ceil(cells.length / SHEET_COLUMNS);
  const background = '#000';
  await sharp({
    create: { width: SHEET_CELL_WIDTH * SHEET_COLUMNS, height: cellHeight * rows, channels: 3, background },
  })
    .composite(
      cells.map((input, i) => ({
        input,
        left: (i % SHEET_COLUMNS) * SHEET_CELL_WIDTH,
        top: Math.floor(i / SHEET_COLUMNS) * cellHeight,
      })),
    )
    .png()
    .toFile(file);
}

/** 计时器取的是最近的结果，分几段量，取中位数，别的程序偶尔抢一下显卡不影响。 */
async function profile(page: Page): Promise<void> {
  const rounds: Record<string, number>[] = [];
  for (let i = 0; i < 9; i++) rounds.push(await page.evaluate(() => window.automation!.measure(40)));
  const median = (list: number[]): number => list.sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const rows = Object.keys(rounds.at(-1)!).map(
    (name) => [name, median(rounds.map((round) => round[name] ?? 0))] as const,
  );
  const sum = (list: typeof rows): string => list.reduce((total, [, ms]) => total + ms, 0).toFixed(2);
  const ours = rows.filter(([name]) => name.startsWith('vfx.')).sort((a, b) => b[1] - a[1]);
  for (const [name, ms] of ours) console.log(`  ${ms.toFixed(3).padStart(7)}  ${name}`);
  console.log(`特效合计 ${sum(ours)} 毫秒，整帧 ${sum(rows)} 毫秒（${width}×${height}，${quality} 档）`);
}
