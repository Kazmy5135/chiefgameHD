import { expect, it } from 'vitest';
import { whyRisky } from '../tools/check/mergeRules.ts';

it('只动自己模块、内容和工具，不用重跑显卡', () => {
  const files = [
    'src/plugins/vfx/index.ts',
    'src/plugins/vfx/shaders/smoke.wgsl',
    'content/effects/a.json',
    'tools/vfx/record.ts',
  ];
  expect(whyRisky(files, ['src/plugins/world/index.ts', 'content/effects/a.json'])).toBeUndefined();
});

it.each([
  ['src/engine/engine.ts', '公共代码'],
  ['src/app/main.ts', '公共代码'],
  ['src/plugins/index.ts', '公共代码'],
  ['pnpm-lock.yaml', '公共代码'],
])('动了 %s 要跑完整的', (file, reason) => {
  expect(whyRisky(['content/a.json', file], [])).toContain(reason);
});

it('一个分支动了别人的模块，要跑完整的', () => {
  const files = ['src/plugins/vfx/index.ts', 'src/plugins/water-rain/shaders/water.wgsl'];
  expect(whyRisky(files, [])).toContain('不止一个模块');
});

it('main 上也改了同一个代码文件，就算自动合上了也要跑完整的', () => {
  const file = 'src/plugins/vfx/shaders/smoke.wgsl';
  expect(whyRisky([file], [file])).toContain('main 上也改了');
});
