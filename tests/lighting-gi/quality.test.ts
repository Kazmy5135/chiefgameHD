import { expect, test } from 'vitest';
import { QUALITY_TIERS } from '#engine';
import { ENGINE_QUALITY } from '../../src/engine/render/quality.ts';
import { NEVER_REST } from '../../src/plugins/lighting-gi/historyLimit.ts';
import { LIGHTING_GI_QUALITY } from '../../src/plugins/lighting-gi/quality.ts';

test.each(QUALITY_TIERS)('%s 档光线起点让出的模型分级误差和引擎一致', (tier) => {
  expect(LIGHTING_GI_QUALITY[tier].lodPixelError).toBe(ENGINE_QUALITY[tier].lodPixelError);
});

test('省法一档比一档省，截图档不省', () => {
  const { low, medium, high, capture } = LIGHTING_GI_QUALITY;
  for (const { economies } of [low, medium, high]) {
    expect(economies).toHaveLength(4);
    economies.slice(1).forEach((economy, i) => {
      const before = economies[i];
      expect(economy.rest[1]).toBeGreaterThanOrEqual(before.rest[1]);
      expect(economy.smoothestResting).toBeLessThanOrEqual(before.smoothestResting);
      expect(economy.maxRoughness).toBeLessThanOrEqual(before.maxRoughness);
      expect(economy.probeShare).toBeLessThanOrEqual(before.probeShare);
    });
  }
  expect(capture.economies.map(({ rest }) => rest)).toEqual([NEVER_REST]);
});
