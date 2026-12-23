/**
 * 把贴图压成 KTX2，显存只占四分之一。例：
 *   pnpm textures --kind color public/assets/materials/hull.png    旁边生成 hull.ktx2
 *   pnpm textures --kind normal a.png b.png --max 1024
 *   pnpm textures public/assets/models/crab.glb                    内嵌贴图原地换掉，种类按材质槽认
 * --kind：color 底色和自发光；data 粗糙度等数据；normal 法线。--out 换输出目录。
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { TextureCompressor } from './textures/compressor.ts';
import { compressModel } from './textures/compressModel.ts';
import { writeKtx2 } from './textures/ktx2Writer.ts';
import { TEXTURE_KINDS, type TextureKind } from './textures/mips.ts';

const { values, positionals: files } = parseArgs({
  allowPositionals: true,
  options: {
    kind: { type: 'string' },
    max: { type: 'string', default: '2048' },
    out: { type: 'string' },
  },
});
if (files.length === 0) throw new Error('用法：pnpm textures [--kind color|data|normal] <图片或 GLB>…');
const maxSize = Number(values.max);
const compressor = new TextureCompressor();
try {
  for (const file of files) await convert(file);
} finally {
  await compressor.close();
}

async function convert(file: string): Promise<void> {
  const { dir, name, ext } = path.parse(file);
  const directory = values.out ?? dir;
  if (directory) await mkdir(directory, { recursive: true });
  if (ext === '.glb') {
    const output = path.join(directory, `${name}.glb`);
    const count = await compressModel(file, output, compressor, maxSize);
    console.log(`${output}：换了 ${count} 张贴图，${await sizeOf(file)} → ${await sizeOf(output)}`);
    return;
  }
  const output = path.join(directory, `${name}.ktx2`);
  await writeFile(output, writeKtx2(await compressor.compress(await readFile(file), requireKind(), maxSize)));
  console.log(`${output}：${await sizeOf(output)}`);
}

function requireKind(): TextureKind {
  const kind = TEXTURE_KINDS.find((known) => known === values.kind);
  if (!kind) throw new Error(`单独的图片要用 --kind 说明种类：${TEXTURE_KINDS.join('、')}`);
  return kind;
}

async function sizeOf(file: string): Promise<string> {
  return `${((await stat(file)).size / 1024 / 1024).toFixed(1)} MB`;
}
