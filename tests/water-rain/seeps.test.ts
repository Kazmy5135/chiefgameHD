import { describe, expect, it } from 'vitest';
import { SITE_BYTES } from '../../src/plugins/water-rain/rain/dripSprites.ts';
import { packSeeps } from '../../src/plugins/water-rain/rain/seepField.ts';

describe('手摆的渗水点', () => {
  it('按 DripSite 的格式排：位置、落点高度、往外的方向、水量、种子', () => {
    const data = packSeeps([
      { position: [1, 2, 3], ground: 0, flow: 0.5 },
      { position: [-4, 8, -61], ground: 0.4, flow: 0.25 },
    ]);
    expect(data.byteLength).toBe(2 * SITE_BYTES);
    const floats = new Float32Array(data);
    expect([...floats.slice(8, 15)]).toEqual([-4, 8, -61, expect.closeTo(0.4), 1, 0, 0.25]);
    const seeds = new Uint32Array(data);
    expect(seeds[7]).not.toBe(seeds[15]);
  });
});
