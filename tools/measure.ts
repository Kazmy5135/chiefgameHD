/**
 * 逐 pass 的显卡耗时。例：
 *   pnpm measure --scene scald_blockout --shot 01_dry --only engine.
 * 受别的程序影响，单次有 10% 上下的浮动；比较两个版本时各跑几次。
 */
import { parseArgs } from 'node:util';
import { captureShot, requireHardwareAdapter, requireNoErrors, withScenePage } from './lib/page.ts';

const { values } = parseArgs({
  options: {
    scene: { type: 'string', default: 'scald_blockout' },
    shot: { type: 'string' },
    quality: { type: 'string', default: 'high' },
    size: { type: 'string', default: '1920x1080' },
    frames: { type: 'string', default: '120' },
    only: { type: 'string', default: '' },
  },
});
const [width, height] = values.size.split('x').map(Number);

await withScenePage({ scene: values.scene, quality: values.quality, seed: 1 }, async (page) => {
  await requireHardwareAdapter(page);
  const shots = values.shot ? [values.shot] : await page.evaluate(() => window.automation!.shots);
  for (const shot of shots) {
    await captureShot(page, { shot, width, height });
    const timings = await page.evaluate(
      (frames) => window.automation!.measure(frames),
      Number(values.frames),
    );
    const rows = Object.entries(timings).filter(([name]) => name.startsWith(values.only));
    const total = rows.reduce((sum, [, ms]) => sum + ms, 0);
    console.log(`\n${shot}`);
    for (const [name, ms] of [...rows, ['合计', total] as const])
      console.log(`${ms.toFixed(2).padStart(7)}  ${name}`);
  }
  await requireNoErrors(page);
});
