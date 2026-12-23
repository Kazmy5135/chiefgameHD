import { expect, test } from 'vitest';
import { QUALITY_TIERS } from '#engine';
import { ENGINE_QUALITY } from '../../src/engine/render/quality.ts';
import { LIGHTING_GI_QUALITY } from '../../src/plugins/lighting-gi/quality.ts';

test.each(QUALITY_TIERS)('%s 档光线起点让出的模型分级误差和引擎一致', (tier) => {
  expect(LIGHTING_GI_QUALITY[tier].lodPixelError).toBe(ENGINE_QUALITY[tier].lodPixelError);
});
