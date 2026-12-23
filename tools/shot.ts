/**
 * 截图。例：
 *   pnpm shot --scene test_bench --shot hero --weather 60 --quality capture
 * 省略 --shot 截全部机位；省略 --weather 用机位自己的时刻。输出到 output/。
 */
import path from 'node:path';
import { parseArgs } from 'node:util';
import { captureScene } from './lib/captureScene.ts';
import { ROOT } from './lib/paths.ts';

const { values } = parseArgs({
  options: {
    scene: { type: 'string', default: 'test_bench' },
    shot: { type: 'string' },
    weather: { type: 'string' },
    quality: { type: 'string', default: 'capture' },
    models: { type: 'string' },
    seed: { type: 'string', default: '1' },
    size: { type: 'string', default: '1920x1080' },
    out: { type: 'string', default: path.join(ROOT, 'output') },
  },
});

await captureScene({
  scene: values.scene,
  quality: values.quality,
  seed: Number(values.seed),
  models: values.models,
  shots: values.shot === undefined ? undefined : [values.shot],
  weatherTime: values.weather === undefined ? undefined : Number(values.weather),
  size: values.size,
  out: values.out,
});
