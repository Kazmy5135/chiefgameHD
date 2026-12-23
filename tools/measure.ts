/**
 * 显卡耗时：整帧、各模块、逐 pass，和占显存最多的贴图。例：
 *   pnpm measure --scene scald_eaves --rounds 3
 *   pnpm measure --scene scald_eaves --shot 01_dry --only engine.
 * --urgent 排在别的截图前面，大家都在等这个数时才用。
 */
import { parseArgs } from 'node:util';
import type { Page } from 'playwright-core';
import type { GpuTimings } from '../src/app/automation.ts';
import { watchGpu, type GpuLoad } from './lib/gpuLoad.ts';
import { captureShot, requireHardwareAdapter, requireNoErrors, withScenePage } from './lib/page.ts';
import { byModule, isDisturbed, medianTimings, spread } from './lib/timings.ts';

const LARGEST_TEXTURES = 10;
/** 受干扰的重量；一直有干扰就用手上的，并说明。 */
const EXTRA_ROUNDS = 3;

const { values } = parseArgs({
  options: {
    scene: { type: 'string', default: 'scald_eaves' },
    shot: { type: 'string' },
    quality: { type: 'string', default: 'high' },
    size: { type: 'string', default: '1920x1080' },
    frames: { type: 'string', default: '120' },
    rounds: { type: 'string', default: '1' },
    only: { type: 'string', default: '' },
    urgent: { type: 'boolean', default: false },
  },
});
const [width, height] = values.size.split('x').map(Number);

interface Round {
  readonly timings: GpuTimings;
  readonly load: GpuLoad;
}

await withScenePage(
  { scene: values.scene, quality: values.quality, seed: 1 },
  async (page) => {
    await requireHardwareAdapter(page);
    const shots = values.shot ? [values.shot] : await page.evaluate(() => window.automation!.shots);
    for (const shot of shots) printShot(shot, await measureShot(page, shot));
    await printTextures(page);
    await requireNoErrors(page);
  },
  values.urgent ? 'review' : 'shot',
);

async function measureShot(page: Page, shot: string): Promise<Round[]> {
  const wanted = Number(values.rounds);
  const rounds: Round[] = [];
  const clean = (): Round[] => rounds.filter(({ load }) => !isDisturbed(load));
  while (clean().length < wanted && rounds.length < wanted + EXTRA_ROUNDS)
    rounds.push(await measureOnce(page, shot));
  return clean().length > 0 ? clean() : rounds;
}

/** 每轮都从头摆好机位和天气，几轮量的是同一段。 */
async function measureOnce(page: Page, shot: string): Promise<Round> {
  await captureShot(page, { shot, width, height });
  const play = (): Promise<GpuTimings> =>
    page.evaluate((frames) => window.automation!.measure(frames), Number(values.frames));
  const { result, load } = await watchGpu(play);
  return { timings: result, load };
}

function printShot(shot: string, rounds: readonly Round[]): void {
  const frames = rounds.map(({ timings }) => timings.frame);
  const { frame, passes } = medianTimings(rounds.map(({ timings }) => timings));
  console.log(`\n${shot}：整帧 ${frame.toFixed(2)} 毫秒（${rounds.length} 轮，${spread(frames)}）`);
  for (const { load } of rounds)
    if (isDisturbed(load))
      console.log(`  受干扰：频率最低 ${load.clock} MHz，${load.rival.name} 占 ${load.rival.percent}%`);
  const modules = byModule(passes).map(([name, ms]) => `${name} ${ms.toFixed(2)}`);
  console.log(`  各模块：${modules.join('，')}`);
  const rows = Object.entries(passes).filter(([name]) => name.startsWith(values.only));
  for (const [name, ms] of rows.toSorted(([, a], [, b]) => b - a))
    console.log(`${ms.toFixed(2).padStart(7)}  ${name}`);
}

async function printTextures(page: Page): Promise<void> {
  const { total, budget, records } = await page.evaluate(() => window.automation!.textures());
  console.log(`\n贴图 ${records.length} 张，${total.toFixed(1)} / ${budget} MB`);
  for (const { name, format, width, height, megabytes } of records.slice(0, LARGEST_TEXTURES))
    console.log(`${megabytes.toFixed(1).padStart(7)}  ${name}（${width}×${height} ${format}）`);
}
