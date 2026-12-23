/**
 * 截图。例：
 *   pnpm shot --scene test_bench --shot hero --weather 60 --quality capture
 * 省略 --shot 截全部机位；省略 --weather 用机位自己的时刻。输出到 output/。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { captureShot, requireHardwareAdapter, requireNoErrors, withScenePage } from './lib/page.ts';
import { ROOT } from './lib/paths.ts';

const { values } = parseArgs({
  options: {
    scene: { type: 'string', default: 'test_bench' },
    shot: { type: 'string' },
    weather: { type: 'string' },
    quality: { type: 'string', default: 'capture' },
    seed: { type: 'string', default: '1' },
    size: { type: 'string', default: '1920x1080' },
    out: { type: 'string', default: path.join(ROOT, 'output') },
  },
});

const [width, height] = values.size.split('x').map(Number);
const weatherTime = values.weather === undefined ? undefined : Number(values.weather);
const { scene, quality, out } = values;

await withScenePage({ scene, quality, seed: Number(values.seed) }, async (page) => {
  console.log(`显卡：${await requireHardwareAdapter(page)}`);
  const shots = values.shot ? [values.shot] : await page.evaluate(() => window.automation!.shots);
  await mkdir(out, { recursive: true });
  for (const shot of shots) {
    const image = await captureShot(page, { shot, weatherTime, width, height });
    const moment = weatherTime === undefined ? '' : `_t${weatherTime}`;
    const file = path.join(out, `${scene}_${shot}${moment}_${quality}.png`);
    await writeFile(file, image);
    console.log(file);
  }
  await requireNoErrors(page);
});
