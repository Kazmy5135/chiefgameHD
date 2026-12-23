/**
 * 在处理器上把一段特效拍成一张连续小图，不占显卡、不用排队；定稿前都用它。例：
 *   node tools/vfx/strip.ts --scene test_bench --shot hero --weather 60 --seconds 2
 * 输出 output/<场景>_<机位>_strip.png，从左到右、从上到下。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { ROOT } from '../lib/paths.ts';
import { createSoftwareEngine } from '../software/engine.ts';

const FRAMES_PER_SECOND = 30;

const { values } = parseArgs({
  options: {
    scene: { type: 'string', default: 'test_bench' },
    shot: { type: 'string', default: 'hero' },
    weather: { type: 'string', default: '20' },
    seconds: { type: 'string', default: '2' },
    /** 拍几张。 */
    cells: { type: 'string', default: '9' },
    columns: { type: 'string', default: '3' },
    size: { type: 'string', default: '480x270' },
    models: { type: 'string' },
    quality: { type: 'string', default: 'low' },
    out: { type: 'string', default: path.join(ROOT, 'output') },
  },
});
const { scene, shot, models, out } = values;
const [width, height] = values.size.split('x').map(Number);
const [cells, columns] = [Number(values.cells), Number(values.columns)];
const total = Math.max(cells, Math.round(Number(values.seconds) * FRAMES_PER_SECOND));

const tier = values.quality as 'low' | 'high';
const { engine, readImage } = await createSoftwareEngine({ tier, seed: 1, models, width, height });
await engine.stage(`scenes/${scene}`, shot, Number(values.weather));
const images: Buffer[] = [];
for (let i = 0; i < total; i++) {
  engine.frame(1 / FRAMES_PER_SECOND);
  if (images.length < cells && i >= Math.floor((images.length * total) / cells))
    images.push(await readImage());
}

await mkdir(out, { recursive: true });
const file = path.join(out, `${scene}_${shot}_strip.png`);
const sheet = { width: width * columns, height: height * Math.ceil(cells / columns), channels: 3 as const };
const placed = images.map((input, i) => ({
  input,
  left: (i % columns) * width,
  top: Math.floor(i / columns) * height,
}));
await writeFile(
  file,
  await sharp({ create: { ...sheet, background: '#000' } })
    .composite(placed)
    .png()
    .toBuffer(),
);
console.log(file);
const errors = [...engine.gpu.errors, ...(await engine.shaders.collectErrors())];
for (const error of errors) console.error(error);
// 软件设备不会自己退出
process.exit(errors.length > 0 ? 1 : 0);
