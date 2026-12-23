/**
 * 真显卡检查：编译全部着色器变体，渲染测试场景和灰模场景的每个机位，确认画面有内容、截图能重现、没有校验错误。
 * 运行：pnpm check:gpu
 */
import sharp from 'sharp';
import type { Page } from 'playwright-core';
import { captureShot, requireHardwareAdapter, requireNoErrors, withScenePage } from './lib/page.ts';

const SIZE = { width: 960, height: 540 };
const MEASURE_SIZE = { width: 1920, height: 1080 };
const MEASURE_FRAMES = 60;
/** 0–255。低于它说明画面全黑或糊成一片。 */
const MIN_CONTRAST = 8;

await withScenePage({ scene: 'test_bench', quality: 'high', seed: 1 }, async (page) => {
  console.log(`显卡：${await requireHardwareAdapter(page)}`);
  const variants = await page.evaluate(() => window.automation!.compileShaders());
  await requireNoErrors(page);
  console.log(`着色器：${variants} 个变体全部通过`);
  await checkShots(page, 'test_bench');
  await reportTimings(page);
});
await withScenePage({ scene: 'scald_blockout', quality: 'high', seed: 1 }, async (page) => {
  await checkShots(page, 'scald_blockout');
  await reportTimings(page);
});

async function checkShots(page: Page, scene: string): Promise<void> {
  const shots = await page.evaluate(() => window.automation!.shots);
  for (const shot of shots) await requireContent(shot, await captureShot(page, { shot, ...SIZE }));
  await requireRepeatable(page, shots[0]);
  await requireTextureBudget(page);
  await requireNoErrors(page);
  console.log(`画面：${scene} 的 ${shots.length} 个机位正常，截图可重现`);
}

async function reportTimings(page: Page): Promise<void> {
  const [shot] = await page.evaluate(() => window.automation!.shots);
  await captureShot(page, { shot, ...MEASURE_SIZE });
  const timings = await page.evaluate((frames) => window.automation!.measure(frames), MEASURE_FRAMES);
  const total = Object.values(timings).reduce((sum, ms) => sum + ms, 0);
  console.log(`耗时：${shot}，1080p high 档合计 ${total.toFixed(1)} 毫秒（仅供参考，受别的程序影响）`);
}

async function requireContent(shot: string, image: Buffer): Promise<void> {
  const { channels } = await sharp(image).removeAlpha().stats();
  const contrast = Math.max(...channels.map(({ stdev }) => stdev));
  if (contrast < MIN_CONTRAST)
    throw new Error(`机位 ${shot} 几乎没有画面，明暗差只有 ${contrast.toFixed(1)}`);
}

async function requireTextureBudget(page: Page): Promise<void> {
  const { total, budget, records } = await page.evaluate(() => window.automation!.textures());
  const summary = `贴图：${records.length} 张，${total.toFixed(0)} / ${budget} MB`;
  if (total > budget) throw new Error(`${summary}，超出预算；pnpm measure 会列出最大的几张`);
  console.log(summary);
}

async function requireRepeatable(page: Page, shot: string): Promise<void> {
  const first = await captureShot(page, { shot, ...SIZE });
  const second = await captureShot(page, { shot, ...SIZE });
  if (!first.equals(second)) throw new Error(`机位 ${shot} 连截两张不一样，有东西没用固定种子或固定时刻`);
}
