import { Field } from '../field.ts';
import { packRelief, type PackedTexture } from '../packing.ts';
import { smoothstep, TileNoise } from '../tileNoise.ts';

const SIZE = 1024;

/** 指甲一样的角质，一张约 0.4 米：一层压一层的生长纹横着 V，细条纹顺着 V，零星剥落。 */
export function horn(): PackedTexture {
  const noise = new TileNoise(41);
  return packRelief(
    Field.paint(SIZE, (u, v) => {
      const bend = 0.055 * noise.fractal(u, v, 3, 3, { octaves: 3 });
      const ribs =
        growthSteps(noise, u, v + bend, 11) * 0.5 + growthSteps(noise, u, v + bend * 1.2, 37) * 0.16;
      const striation = 0.07 * noise.fractal(u, v, 84, 5, { octaves: 2 });
      const swell = 0.35 * noise.fractal(u, v, 4, 4, { octaves: 2 });
      const [warpU, warpV] = noise.warp(u, v, 0.05, 9);
      const peeled = smoothstep(0.24, 0.3, noise.fractal(warpU, warpV, 5, 8, { octaves: 3, gain: 0.6 }));
      return ribs * (1 - 0.6 * peeled) + striation + swell - 0.14 * peeled;
    }),
  );
}

/** 生长纹的断面：缓缓升起，到边沿陡降。每一层厚薄不同，有的地方磨平了。 */
function growthSteps(noise: TileNoise, u: number, v: number, count: number): number {
  const position = v * count + 0.3 * noise.gradient(u, v, 6, count);
  const phase = position - Math.floor(position);
  const worn = smoothstep(-0.5, 0.35, noise.fractal(u, v, 5, 9, { octaves: 2 }));
  return phase * smoothstep(1, 0.86, phase) * worn;
}

/** 湿肉，一张约 0.3 米：顺着 V 的肌纤维；白筋是最高的部分，高度 0.7 以上就是筋。 */
export function flesh(): PackedTexture {
  const noise = new TileNoise(43);
  return packRelief(
    Field.paint(SIZE, (u, v) => {
      const warpU = u + 0.03 * noise.fractal(u, v, 3, 2, { octaves: 3 });
      const bundle = 0.34 * noise.fractal(warpU, v, 11, 2, { octaves: 2, gain: 0.35 });
      const fibre = 0.09 * noise.ridge(warpU, v, 34, 3, { octaves: 2 });
      const swell = 0.2 * noise.fractal(u, v, 4, 3, { octaves: 2 });
      // 筋只在少数地方浮上来，粗细不匀，断断续续
      const surfacing = smoothstep(0.02, 0.4, noise.fractal(u, v, 4, 3, { octaves: 3 }));
      const thread = (count: number, layer: number): number =>
        1 -
        Math.abs(Math.sin(Math.PI * (count * u + 0.9 * noise.fractal(u, v, 2 + layer, 2, { octaves: 3 }))));
      const sinew = surfacing * smoothstep(0.86, 1, Math.max(thread(5, 0), thread(7, 1) - 0.03));
      return 0.3 + bundle + fibre + swell + 0.3 * sinew;
    }),
  );
}

/** 泡皱的皮，一张约 0.25 米：弯弯绕绕的指腹纹、细皮纹；水泡是最高的部分，高度 0.75 以上。 */
export function wrinkledSkin(): PackedTexture {
  const noise = new TileNoise(47);
  return packRelief(
    Field.paint(SIZE, (u, v) => {
      const winding = noise.fractal(u, v, 4, 4, { octaves: 2, gain: 0.4 });
      const crease = Math.abs(Math.sin(winding * 17 + 0.8 * noise.gradient(u, v, 20)));
      const pruned = smoothstep(-0.3, 0.4, noise.fractal(v, u, 3, 3, { octaves: 2 }));
      const puffy = 0.3 * (1 - pruned * (1 - crease ** 0.6)) + 0.12 * noise.fractal(u, v, 7, 7);
      const pores = noise.cells(u, v, 88);
      const texture = 0.045 * smoothstep(0, 0.35, pores.second - pores.nearest);
      const [warpU, warpV] = noise.warp(u, v, 0.05, 7);
      const blister = noise.spots(warpU, warpV, 9, 0.5, 0.25);
      const dome = smoothstep(1, 0.25, blister.distance);
      const slack = 0.05 * dome * noise.fractal(u, v, 26, 26, { octaves: 2 });
      return (puffy + texture) * (1 - dome) + 0.62 * dome * (0.7 + 0.3 * blister.id) + slack;
    }),
  );
}
