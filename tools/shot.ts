/**
 * 截图。例：
 *   pnpm shot --scene test_bench --shot hero --weather 60 --quality capture
 *   pnpm shot --scene test_bench --shot hero --software
 *   pnpm shot --scene test_bench --shot hero --software --texture ambientOcclusion --scale 1
 * 省略 --shot 截全部机位；省略 --weather 用机位自己的时刻。输出到 output/。
 * --software 在处理器上渲染小图，不占显卡、不用排队，十几秒一张；正式对图仍用真显卡。
 * --texture 改看渲染图里的一张中间贴图，--scale 是亮度倍数。
 */
import path from 'node:path';
import { parseArgs } from 'node:util';
import { captureScene } from './lib/captureScene.ts';
import { ROOT } from './lib/paths.ts';
import { captureInSoftware } from './software/captureInSoftware.ts';

const { values } = parseArgs({
  options: {
    scene: { type: 'string', default: 'test_bench' },
    shot: { type: 'string' },
    weather: { type: 'string' },
    quality: { type: 'string' },
    models: { type: 'string' },
    seed: { type: 'string', default: '1' },
    size: { type: 'string' },
    software: { type: 'boolean', default: false },
    texture: { type: 'string' },
    scale: { type: 'string', default: '1' },
    out: { type: 'string', default: path.join(ROOT, 'output') },
  },
});

const { software, texture } = values;
if (texture && !software) throw new Error('--texture 要和 --software 一起用');
const options = {
  scene: values.scene,
  quality: values.quality ?? (software ? 'low' : 'capture'),
  seed: Number(values.seed),
  models: values.models,
  shots: values.shot === undefined ? undefined : [values.shot],
  weatherTime: values.weather === undefined ? undefined : Number(values.weather),
  size: values.size ?? (software ? '640x360' : '1920x1080'),
  out: values.out,
};
const view = texture === undefined ? undefined : { texture, scale: Number(values.scale) };
if (software) await captureInSoftware(options, view);
else await captureScene(options);
