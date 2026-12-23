import { Random } from '../../../src/engine/core/random.ts';
import { drawStroke, Field } from '../field.ts';
import { packRelief, type PackedTexture } from '../packing.ts';
import { smoothstep, TileNoise } from '../tileNoise.ts';

const SIZE = 1024;

/** 铸铁面，一张约 0.6 米：翻砂留下的鼓包、颗粒，和大小不一的砂眼。 */
export function castIron(): PackedTexture {
  const noise = new TileNoise(31);
  return packRelief(
    Field.paint(SIZE, (u, v) => {
      const lumps = 1.6 * noise.fractal(u, v, 6, 6, { octaves: 4, gain: 0.5 });
      const grain = 0.07 * noise.fractal(u, v, 90, 90, { octaves: 2 });
      const fine = pit(noise, u, v, 46, 0.3, 0.3) * 0.07;
      const large = pit(noise, u, v, 11, 0.24, 0.22) * 0.22;
      return lumps + grain - fine - large;
    }),
  );
}

/** 不规则的小坑，中间最深。 */
function pit(
  noise: TileNoise,
  u: number,
  v: number,
  frequency: number,
  radius: number,
  share: number,
): number {
  const [warpU, warpV] = noise.warp(u, v, 0.35 / frequency, frequency);
  return smoothstep(1, 0.4, noise.spots(warpU, warpV, frequency, radius, share).distance);
}

/** 敲出来的板材，一张约 1 米：浅浅的锤痕、磕碰的小坑、几道长划痕。铜板、黄铜、铁皮共用。 */
export function sheetMetal(): PackedTexture {
  const noise = new TileNoise(37);
  const random = new Random(37);
  const scars = new Field(SIZE);
  for (let i = 0; i < 90; i++) {
    const strength = random.range(0.25, 1);
    drawStroke(
      scars,
      {
        u: random.next(),
        v: random.next(),
        angle: random.range(0, Math.PI * 2),
        length: random.range(0.02, 0.2),
        radius: 0.001,
        strength: (t) => strength * Math.sin(Math.PI * t),
        wander: 0.0006,
      },
      random,
    );
  }
  return packRelief(
    Field.paint(SIZE, (u, v) => {
      const waves = 1.5 * noise.fractal(u, v, 3, 3, { octaves: 2 });
      const [warpU, warpV] = noise.warp(u, v, 0.02, 7);
      const { nearest } = noise.cells(warpU, warpV, 13);
      const hammered = 0.2 * nearest * nearest;
      const dings = pit(noise, u, v, 9, 0.16, 0.25) * 0.14;
      const grain = 0.035 * noise.fractal(u, v, 60, 60, { octaves: 3, gain: 0.7 });
      return waves + hammered - dings + grain - 0.05 * scars.at(Math.floor(u * SIZE), Math.floor(v * SIZE));
    }),
  );
}
