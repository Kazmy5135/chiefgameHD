/**
 * 不开游戏，查混音：用游戏里那份混音代码，把几段剧本离线混成 WAV，量主线程花了多久。
 *   node tools/audio/mixdown.ts             全部剧本
 *   node tools/audio/mixdown.ts weather     只混一段
 * 存到 output/audio/mix/。之后用 tools/audio/inspect_mix.py 量响度、画图。不用显卡，不排队。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { serveSource } from '../lib/page.ts';
import { ROOT } from '../lib/paths.ts';

/** 主线程每帧最多用这么久，毫秒。 */
const BUDGET = 0.5;
const SAMPLE_RATE = 48000;
const OUT = path.join(ROOT, 'output/audio/mix');

const server = await serveSource();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-gpu'] });
try {
  await mkdir(OUT, { recursive: true });
  const first = await openPage();
  const names = process.argv.length > 2 ? process.argv.slice(2) : await first.evaluate(() => window.plays);
  // 几段一起混，每段一页
  await Promise.all(names.map(async (name) => render(await openPage(), name)));
} finally {
  await browser.close();
  await server.close();
}

async function openPage(): Promise<Page> {
  const page = await browser.newPage();
  await page.goto(`${server.url}tools/audio/mixdown/index.html`);
  await page.waitForFunction(() => 'mixdown' in window);
  return page;
}

async function render(page: Page, name: string): Promise<void> {
  const { pcm, cost, mostVoices } = await page.evaluate((play) => window.mixdown(play), name);
  await writeFile(path.join(OUT, `${name}.wav`), wav(Buffer.from(pcm, 'base64')));
  const times = `平均 ${cost.mean.toFixed(3)}，百分之九十九在 ${cost.p99.toFixed(3)} 以内，最长 ${cost.worst.toFixed(2)}`;
  console.log(`${name}：主线程每帧毫秒 ${times}；同时最多 ${mostVoices} 声`);
  if (cost.p99 > BUDGET) process.exitCode = 1;
}

function wav(samples: Buffer): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples.length, 40);
  return Buffer.concat([header, samples]);
}
