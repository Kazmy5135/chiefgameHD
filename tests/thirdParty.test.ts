import { expect, it } from 'vitest';
import { ROOT } from '../tools/lib/paths.ts';
import { thirdPartyNotices } from '../tools/lib/thirdParty.ts';

it('成品的声明里有直接和间接依赖，都带许可证原文', () => {
  const notices = thirdPartyNotices(ROOT);
  for (const name of ['@gltf-transform/core', 'meshoptimizer', 'wgpu-matrix', 'zod', 'property-graph'])
    expect(notices).toMatch(new RegExp(`^${name} [\\d.]+（MIT）$`, 'm'));
  expect(notices).toContain('Permission is hereby granted');
  // 只在开发时用的不进成品
  expect(notices).not.toContain('playwright');
});
