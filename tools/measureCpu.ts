/**
 * 主线程每帧忙多久、忙在哪：按显示器的节奏播，每个机位先量总数，再采样分摊到各模块。例：
 *   pnpm measure:cpu
 *   pnpm measure:cpu --shot 02_rain
 *   pnpm measure:cpu --built     量 pnpm build 的成品，只有总数，成品里的名字压缩过，分不出是谁
 */
import { parseArgs } from 'node:util';
import type { CDPSession, Page } from 'playwright-core';
import type { LiveChange } from '../src/app/automation.ts';
import type { LiveReport } from '../src/app/liveProbe.ts';
import {
  functionOf,
  isIdle,
  ownerOf,
  slicesOf,
  startProfile,
  stopProfile,
  totalBy,
  workOf,
} from './lib/cpuProfile.ts';
import { sceneShots } from './lib/sceneShots.ts';
import { openScene, requireHardwareAdapter, serveBuilt, serveSource, withBrowserPage } from './lib/page.ts';

const WARMUP_SECONDS = 1.5;
const MEASURE_SECONDS = 3;
const TOP_WORKS = 14;
const TOP_FUNCTIONS = 14;

const { values } = parseArgs({
  options: {
    scene: { type: 'string', default: 'scald_eaves' },
    shot: { type: 'string' },
    quality: { type: 'string', default: 'high' },
    built: { type: 'boolean', default: false },
    urgent: { type: 'boolean', default: false },
  },
});

await withBrowserPage(
  values.built ? serveBuilt : serveSource,
  async (page, url) => {
    await openScene(page, url, { scene: values.scene, quality: values.quality, seed: 1 });
    await requireHardwareAdapter(page);
    const session = await page.context().newCDPSession(page);
    for (const [shot, { weatherTime }] of Object.entries(sceneShots(values.scene)))
      if (!values.shot || values.shot === shot) await measureShot(page, session, { shot, weatherTime });
  },
  { job: values.urgent ? 'review' : 'shot' },
);

interface Moment {
  readonly shot: string;
  readonly weatherTime: number;
}

async function measureShot(page: Page, session: CDPSession, { shot, weatherTime }: Moment): Promise<void> {
  await play(page, { shot }, 0);
  await play(page, { weatherTime }, WARMUP_SECONDS);
  const { frames, busy, worst } = await play(page, { weatherTime }, MEASURE_SECONDS);
  console.log(
    `\n${shot}：每帧忙 ${busy.toFixed(1)} 毫秒，${(frames / MEASURE_SECONDS).toFixed(0)} 帧/秒，最长一帧 ${worst.toFixed(0)} 毫秒`,
  );
  if (values.built) return;

  await startProfile(session);
  const sampled = await play(page, { weatherTime }, MEASURE_SECONDS);
  const slices = slicesOf(await stopProfile(session)).filter((slice) => !isIdle(slice));
  const print = (title: string, rows: [string, number][]): void => {
    console.log(`  ${title}`);
    for (const [name, ms] of rows) console.log(`${(ms / sampled.frames).toFixed(2).padStart(9)}  ${name}`);
  };
  print('归谁', totalBy(slices, ownerOf));
  print('做什么', totalBy(slices, workOf).slice(0, TOP_WORKS));
  print('哪个函数', totalBy(slices, functionOf).slice(0, TOP_FUNCTIONS));
}

function play(page: Page, change: LiveChange, seconds: number): Promise<LiveReport> {
  return page.evaluate(({ change, seconds }) => window.automation!.playLive(change, seconds), {
    change,
    seconds,
  });
}
