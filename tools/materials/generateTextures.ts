/**
 * 生成材质库的可平铺贴图，写到 public/assets/materials/。
 *   node tools/materials/generateTextures.ts            全部
 *   node tools/materials/generateTextures.ts horn wood  只生成这几张
 * 同样的代码必须得到逐字节相同的图，所以随机数只用固定种子。
 */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { TEXTURE_RECIPES } from './recipes/index.ts';

const OUTPUT = join(import.meta.dirname, '../../public/assets/materials');

async function main(requested: readonly string[]): Promise<void> {
  const known = Object.keys(TEXTURE_RECIPES);
  const unknown = requested.filter((name) => !known.includes(name));
  if (unknown.length > 0) throw new Error(`没有贴图 ${unknown.join('、')}，已有：${known.join('、')}`);

  await mkdir(OUTPUT, { recursive: true });
  for (const name of requested.length > 0 ? requested : known) {
    const started = performance.now();
    const { size, pixels } = TEXTURE_RECIPES[name]!();
    const { size: bytes } = await sharp(pixels, { raw: { width: size, height: size, channels: 4 } })
      .png({ compressionLevel: 9 })
      .toFile(join(OUTPUT, `${name}.png`));
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    console.log(`${name.padEnd(14)} ${size}² ${(bytes / 1048576).toFixed(1)} MB  ${seconds} 秒`);
  }
}

await main(process.argv.slice(2));
