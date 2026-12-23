import { expect, it } from 'vitest';
import { listShaderVariants } from '../src/app/shaderVariants.ts';

it('每行 check 是一个变体，没有就编译一次', () => {
  const sources = new Map([
    ['a', '// 说明\n// check: N=4 ON=true\n// check: MODEL=x/y.wgsl ON=false\ncode'],
    ['b', 'code'],
  ]);
  expect(listShaderVariants(sources)).toEqual([
    { path: 'a', defines: { N: 4, ON: true } },
    { path: 'a', defines: { MODEL: 'x/y.wgsl', ON: false } },
    { path: 'b' },
  ]);
});
