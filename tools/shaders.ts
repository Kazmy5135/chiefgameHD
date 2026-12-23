/**
 * 编译 WGSL，不占显卡、不用排队，改着色器时随手跑。例：
 *   pnpm shaders              全部
 *   pnpm shaders vfx/ sky     路径里含有这些字的
 */
import { listShaderVariants } from '../src/app/shaderVariants.ts';
import { readShaders } from './lib/shaders.ts';
import { createSoftwareEngine } from './software/engine.ts';

const filters = process.argv.slice(2).map((filter) => filter.replaceAll('\\', '/'));
const variants = listShaderVariants(readShaders()).filter(
  ({ path }) => filters.length === 0 || filters.some((filter) => path.includes(filter)),
);
if (variants.length === 0) throw new Error(`没有路径含有 ${filters.join('、')} 的着色器`);

// 插件会往引擎的着色器里挂钩子，装好插件再编译才和网页里一样
const { engine } = await createSoftwareEngine({
  tier: 'low',
  seed: 1,
  width: 1,
  height: 1,
  isCompileOnly: true,
});
for (const variant of variants) engine.shaders.program(variant);
const errors = await engine.shaders.collectErrors();
console.log(`${variants.length} 个变体，${errors.length} 个错误`);
process.exit(errors.length > 0 ? 1 : 0);
