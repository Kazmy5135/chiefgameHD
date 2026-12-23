import { Field } from '../field.ts';
import { packRelief, type PackedTexture } from '../packing.ts';
import { smoothstep, TileNoise } from '../tileNoise.ts';

const SIZE = 512;

/** 皮革，一张约 0.12 米：挤在一起的小皮粒，被几道弯折压出来的细皱断开。 */
export function leather(): PackedTexture {
  const noise = new TileNoise(83);
  return packRelief(
    Field.paint(SIZE, (u, v) => {
      const [warpU, warpV] = noise.warp(u, v, 0.02, 8);
      const cell = noise.cells(warpU, warpV, 34);
      const pebbles = smoothstep(0.02, 0.4, cell.second - cell.nearest);
      const [creaseU, creaseV] = noise.warp(u, v, 0.06, 4);
      const creases = smoothstep(0.78, 0.97, noise.ridge(creaseU, creaseV, 4, 5, { octaves: 2 }));
      const swell = noise.fractal(u, v, 5, 5, { octaves: 3 });
      return 0.42 * pebbles - 0.5 * creases + 0.45 * swell;
    }),
  );
}

/** 粗平纹布，一张 32 × 32 根纱：一上一下，纱线粗细不匀，偶尔有个纱结。 */
export function weave(): PackedTexture {
  const noise = new TileNoise(89);
  const threads = 32;
  return packRelief(
    Field.paint(SIZE, (u, v) => {
      const warpU = u + 0.004 * noise.fractal(u, v, 6, 3, { octaves: 2 });
      const warpV = v + 0.004 * noise.fractal(v, u, 6, 3, { octaves: 2 });
      const over = Math.sin(Math.PI * warpU * threads) * Math.sin(Math.PI * warpV * threads);
      const across = Math.abs(Math.sin(Math.PI * warpU * threads));
      const along = Math.abs(Math.sin(Math.PI * warpV * threads));
      const thread = over > 0 ? across ** 0.6 : along ** 0.6;
      const crown = 0.55 + 0.45 * Math.abs(over);
      const slub = noise.fractal(u, v, 3, 32, { octaves: 2 }) + noise.fractal(u, v, 32, 3, { octaves: 2 });
      return thread * crown + 0.18 * slub;
    }),
  );
}

/** 罗纹针织，一张 6 条罗纹：竖条顺着 V，每条由一串 V 字针脚叠成。 */
export function knit(): PackedTexture {
  const noise = new TileNoise(97);
  const ribs = 6;
  const stitches = 14;
  return packRelief(
    Field.paint(SIZE, (u, v) => {
      const position = u * ribs + 0.05 * noise.fractal(u, v, 4, 4, { octaves: 2 });
      const across = (position - Math.floor(position)) * 2 - 1;
      const rib = Math.sqrt(Math.max(0, 1 - across * across));
      const lean = (v * stitches + 0.7 * Math.abs(across)) % 1;
      const stitch = Math.sin(Math.PI * lean) ** 0.7;
      const yarn = 0.05 * noise.fractal(u, v, 60, 40, { octaves: 2 });
      return rib * (0.7 + 0.3 * stitch) + yarn;
    }),
  );
}
