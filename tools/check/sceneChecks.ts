import sharp from 'sharp';
import type { Page } from 'playwright-core';
import type { QualityTier } from '../../src/engine/index.ts';
import { captureShot, requireHardwareAdapter, requireNoErrors } from '../lib/page.ts';

const SIZE = { width: 960, height: 540 };
const MEASURE_SIZE = { width: 1920, height: 1080 };
const MEASURE_FRAMES = 60;
/** 0–255。低于它说明画面全黑或糊成一片。 */
const MIN_CONTRAST = 8;

export interface SceneCheck {
  /** 记录文件的名字，只用英文：Node 在 Windows 上删不掉中文名的文件。 */
  readonly id: string;
  readonly name: string;
  readonly scene: string;
  readonly quality: QualityTier;
  /** 除了场景用到的，还依赖哪些输入，写法见 lib/checkInputs.ts。 */
  readonly inputs?: readonly string[];
  /** 不通过就抛出，通过时返回要打印的几行。 */
  run(page: Page): Promise<string[]>;
}

/** 同一个场景、同一档画质的只打开一次页面。 */
export const SCENE_CHECKS: readonly SceneCheck[] = [
  {
    id: 'shaders',
    name: '着色器',
    scene: 'test_bench',
    quality: 'high',
    inputs: ['shaders:'],
    run: checkShaders,
  },
  { id: 'test_bench', name: '试验台', scene: 'test_bench', quality: 'high', run: checkScene },
  { id: 'scald_eaves', name: '沸雨檐城', scene: 'scald_eaves', quality: 'high', run: checkScene },
  {
    id: 'scald_eaves_medium',
    name: '沸雨檐城，中画质',
    scene: 'scald_eaves',
    quality: 'medium',
    run: checkRain,
  },
  { id: 'scald_eaves_low', name: '沸雨檐城，低画质', scene: 'scald_eaves', quality: 'low', run: checkRain },
];

async function checkShaders(page: Page): Promise<string[]> {
  const adapter = await requireHardwareAdapter(page);
  const { count, errors } = await page.evaluate(() => window.automation!.compileShaders());
  if (errors.length > 0) throw new Error(`${errors.length} 个着色器错误\n${errors.join('\n')}`);
  await requireNoErrors(page);
  return [`显卡：${adapter}`, `${count} 个变体全部通过`];
}

async function checkScene(page: Page): Promise<string[]> {
  await requireHardwareAdapter(page);
  const shots = await page.evaluate(() => window.automation!.shots);
  const images: Buffer[] = [];
  for (const shot of shots) {
    const image = await captureShot(page, { shot, ...SIZE });
    await requireContent(shot, image);
    images.push(image);
  }
  // 别的机位都拍过一轮再拍第一个，前面留下的状态没清干净也看得出来
  const again = await captureShot(page, { shot: shots[0], ...SIZE });
  if (!again.equals(images[0]))
    throw new Error(`机位 ${shots[0]} 前后两张不一样，有东西没用固定种子或固定时刻，或者重新加载时没清`);
  const report = [await textureReport(page), `${shots.length} 个机位正常，截图可重现`];
  await requireNoErrors(page);
  return [...report, await timingReport(page, shots[0])];
}

/** 中、低档各有自己的一套 pass，雨里用到的最全；只看有没有画面、有没有报错。 */
async function checkRain(page: Page): Promise<string[]> {
  await requireHardwareAdapter(page);
  await requireContent('02_rain', await captureShot(page, { shot: '02_rain', ...SIZE }));
  await requireNoErrors(page);
  return [await textureReport(page), '02_rain 正常'];
}

async function requireContent(shot: string, image: Buffer): Promise<void> {
  const { channels } = await sharp(image).removeAlpha().stats();
  const contrast = Math.max(...channels.map(({ stdev }) => stdev));
  if (contrast < MIN_CONTRAST)
    throw new Error(`机位 ${shot} 几乎没有画面，明暗差只有 ${contrast.toFixed(1)}`);
}

async function textureReport(page: Page): Promise<string> {
  const { total, budget, records } = await page.evaluate(() => window.automation!.textures());
  const summary = `贴图：${records.length} 张，${total.toFixed(0)} / ${budget} MB`;
  if (total > budget) throw new Error(`${summary}，超出预算；pnpm measure 会列出最大的几张`);
  return summary;
}

async function timingReport(page: Page, shot: string): Promise<string> {
  await captureShot(page, { shot, ...MEASURE_SIZE });
  const timings = await page.evaluate((frames) => window.automation!.measure(frames), MEASURE_FRAMES);
  const total = Object.values(timings).reduce((sum, ms) => sum + ms, 0);
  return `耗时：${shot}，1080p high 档合计 ${total.toFixed(1)} 毫秒（仅供参考，受别的程序影响）`;
}
