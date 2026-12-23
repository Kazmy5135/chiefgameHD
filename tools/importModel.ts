/**
 * 把模型导入引擎，不管是用什么软件做的。例：
 *   pnpm import-model ../chief-assets/out/kettle_crab      目录里要有同名的 kettle_crab.glb
 *   pnpm import-model hull.glb --errors 0.004,0.012,0.03   低级别的允许偏差，米
 *   pnpm import-model hull.glb --final                     定稿，写进仓库要提交的位置
 * 认这些文件，除了 GLB 都可以没有，约定见 docs/ARCHITECTURE.md「导入模型」：
 *   <名>.glb                          最细一级，带材质名、骨架、动画
 *   <名>.lod1.glb …                   更粗的几级，节点同名；没有就自动减面
 *   <名>.lods.json                    { "errors": [各级偏差，米] }；自己出了低级别时必须有
 *   <名>[_图集]_normal.png、_mask.png  GLB 里没嵌贴图时用
 *   <名>.rig.json                     原样抄过去
 * 出一个 GLB：各级合一、贴图压成 KTX2、网格用 meshopt 压缩。默认放 models/_local/，不进仓库。
 */
import { access, copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { Document } from '@gltf-transform/core';
import { z } from 'zod';
import { createGltfIO } from './lib/gltf.ts';
import { ROOT } from './lib/paths.ts';
import { attachMaps } from './models/attachMaps.ts';
import { generateLods } from './models/generateLods.ts';
import { attachLods, mergeLods } from './models/mergeLods.ts';
import { packMeshes } from './models/packMeshes.ts';
import { TextureCompressor } from './textures/compressor.ts';
import { compressTextures } from './textures/compressModel.ts';

const MAX_TEXTURE = 2048;
/** 见 docs/ARCHITECTURE.md「资产」。 */
const MAX_FILE_MB = 20;
const MAX_BOSS_FILE_MB = 30;

const errorsSchema = z.array(z.number().positive()).min(1);

const { values, positionals: inputs } = parseArgs({
  allowPositionals: true,
  options: {
    errors: { type: 'string' },
    final: { type: 'boolean', default: false },
  },
});
if (inputs.length === 0)
  throw new Error('用法：pnpm import-model <GLB 或所在目录>… [--errors 米,米,米] [--final]');
const target = path.join(ROOT, 'public/assets/models', values.final ? '' : '_local');
const wantedErrors = values.errors && errorsSchema.parse(values.errors.split(',').map(Number));

const io = await createGltfIO();
const compressor = new TextureCompressor();
try {
  await mkdir(target, { recursive: true });
  for (const input of inputs) await importModel(input);
} finally {
  await compressor.close();
}

async function importModel(input: string): Promise<void> {
  const { name, dir: parent, ext } = path.parse(path.resolve(input));
  const directory = ext === '.glb' ? parent : path.join(parent, name);
  const document = await io.read(path.join(directory, `${name}.glb`));
  const bare = await attachMaps(document, directory, name);
  await addLods(document, directory, name);
  packMeshes(document);
  await compressTextures(document, compressor, MAX_TEXTURE);

  const output = path.join(target, `${name}.glb`);
  await io.write(output, document);
  const rig = path.join(directory, `${name}.rig.json`);
  if (await exists(rig)) await copyFile(rig, path.join(target, `${name}.rig.json`));

  const size = (await stat(output)).size / 1024 / 1024;
  console.log(`${path.relative(ROOT, output)}：${size.toFixed(1)} MB，${describe(document)}`);
  if (bare.length > 0) console.log(`  没有烘焙贴图的材质：${bare.join('、')}`);
  if (size > MAX_FILE_MB) {
    console.warn(`  注意：单个文件上限 ${MAX_FILE_MB} MB，只有 Boss 整套放宽到 ${MAX_BOSS_FILE_MB} MB`);
  }
}

async function addLods(document: Document, directory: string, name: string): Promise<void> {
  const files: string[] = [];
  for (let level = 1; await exists(levelFile(level)); level++) files.push(levelFile(level));
  if (files.length === 0) {
    attachLods(document, await generateLods(document, wantedErrors || undefined));
    return;
  }
  const errors = wantedErrors || (await readErrors(path.join(directory, `${name}.lods.json`)));
  if (errors.length !== files.length) {
    throw new Error(`${name} 有 ${files.length} 个低级别文件，偏差却写了 ${errors.length} 个`);
  }
  const documents = await Promise.all(files.map((file) => io.read(file)));
  mergeLods(
    document,
    documents.map((level, index) => ({ document: level, error: errors[index] })),
  );

  function levelFile(level: number): string {
    return path.join(directory, `${name}.lod${level}.glb`);
  }
}

async function readErrors(file: string): Promise<number[]> {
  if (!(await exists(file))) throw new Error(`带了低级别文件，还要写明各级偏差：${file}，或者用 --errors`);
  return z.object({ errors: errorsSchema }).parse(JSON.parse(await readFile(file, 'utf8'))).errors;
}

function describe(document: Document): string {
  const root = document.getRoot();
  const triangles = new Map<number, number>();
  for (const node of root.listNodes()) {
    const { lod } = node.getExtras() as { lod?: { level: number } };
    const count = (node.getMesh()?.listPrimitives() ?? []).reduce(
      (sum, primitive) => sum + primitive.getIndices()!.getCount() / 3,
      0,
    );
    triangles.set(lod?.level ?? 0, (triangles.get(lod?.level ?? 0) ?? 0) + count);
  }
  const levels = [...triangles].sort(([a], [b]) => a - b).map(([, count]) => count);
  return `各级三角 ${levels.join(' / ')}，${root.listTextures().length} 张贴图，${root.listAnimations().length} 段动作`;
}

async function exists(file: string): Promise<boolean> {
  return access(file).then(
    () => true,
    () => false,
  );
}
