import { Field } from '../field.ts';
import { packRelief, type PackedTexture } from '../packing.ts';
import { smoothstep, TileNoise } from '../tileNoise.ts';

/** 近看的细颗粒，周期只有几十厘米，512 就够。颗粒约占一张图的三十分之一，见 lib/detail.wgsl。 */
const SIZE = 512;

/** 橘皮，一张约 0.4 米：铸件和旧漆面上一厘米左右、互相挤着的小皱，偶尔断开。 */
export function orangePeel(): PackedTexture {
  const noise = new TileNoise(71);
  return packRelief(
    Field.paint(SIZE, (u, v) => {
      const [warpU, warpV] = noise.warp(u, v, 0.02, 12);
      const wrinkles = noise.ridge(warpU, warpV, 20, 30, { octaves: 2, gain: 0.45 });
      const swell = noise.fractal(u, v, 14, 14, { octaves: 2 });
      const grain = noise.fractal(u, v, 80, 80, { octaves: 2 });
      return 0.55 * wrinkles + 0.6 * swell + 0.12 * grain;
    }),
  );
}

/** 砂岩面，一张约 0.4 米：毫米级的砂粒、磨圆的小鼓包、掉了砂粒的麻点。 */
export function grit(): PackedTexture {
  const noise = new TileNoise(73);
  return packRelief(
    Field.paint(SIZE, (u, v) => {
      const swell = noise.fractal(u, v, 9, 9, { octaves: 3, gain: 0.6 });
      const sand = noise.fractal(u, v, 42, 42, { octaves: 3, gain: 0.8 });
      const [warpU, warpV] = noise.warp(u, v, 0.012, 24);
      const pocks = smoothstep(1, 0.3, noise.spots(warpU, warpV, 26, 0.36, 0.4).distance);
      return 0.9 * swell + 0.45 * sand - 0.28 * pocks;
    }),
  );
}
