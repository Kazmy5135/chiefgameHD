import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rainProfileSchema } from '../../src/plugins/water-rain/config/rainProfile.ts';
import { waterProfileSchema } from '../../src/plugins/water-rain/config/waterProfile.ts';

const read = (path: string): unknown => JSON.parse(readFileSync(`content/${path}.json`, 'utf8'));

describe('水和雨的配置', () => {
  it('仓库里的配置都合格', () => {
    expect(waterProfileSchema.safeParse(read('water/scald_marsh')).error).toBeUndefined();
    expect(rainProfileSchema.safeParse(read('rain/black_rain')).error).toBeUndefined();
  });

  it('多写、写反的字段会被指出来', () => {
    const water = read('water/scald_marsh') as Record<string, object>;
    expect(waterProfileSchema.safeParse({ ...water, colour: 1 }).success).toBe(false);
    const reversed = { ...water, swell: { ...water.swell, wavelength: [3, 0.2] } };
    expect(waterProfileSchema.safeParse(reversed).success).toBe(false);
  });
});
