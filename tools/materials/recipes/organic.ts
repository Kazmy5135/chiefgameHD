import { Field } from '../field.ts';
import { packMasks, packRelief, type PackedTexture } from '../packing.ts';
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

/**
 * 血管，四个通道都是强度，大部分地方是 0。
 * R 薄皮底下连成网的粗筋，约五格一张；G 网眼里的毛细血管；B 眼白上的血丝，顺着 V 从眼角爬向虹膜；
 * A 是粗筋晕开的影子，埋得深的地方用。
 */
export function vessels(): PackedTexture {
  // 筋比纤维粗得多，边长减半也够清楚
  const size = SIZE / 2;
  const noise = new TileNoise(53);
  const web = (u: number, v: number, count: number, width: number, layer: number): number => {
    const [warpU, warpV] = noise.warp(u, v, 0.35 / count, count);
    const { nearest, second } = noise.cells(warpU, warpV, count, count, layer);
    // 粗细不匀，有的段落沉下去看不见
    const swell = noise.fractal(u, v, count, count, { octaves: 2 });
    return (
      smoothstep(width * (1 + swell), 0, second - nearest) *
      smoothstep(-0.12, 0.3, swell + 0.35 * noise.fractal(v, u, 3, 3, { octaves: 2 }))
    );
  };
  const thread = (u: number, v: number, count: number, width: number, layer: number): number => {
    const wander = 0.8 * noise.fractal(u, v, 3, 5, { octaves: 5, gain: 0.66 });
    const across = Math.abs(Math.sin(Math.PI * (count * u + wander + 0.37 * layer)));
    const present = noise.fractal(u, v, count, 3, { octaves: 2 });
    return smoothstep(width, 0, across) * smoothstep(-0.05, 0.3, present);
  };
  return packMasks([
    Field.paint(size, (u, v) => web(u, v, 5, 0.065, 0)),
    Field.paint(size, (u, v) => Math.max(0.75 * web(u, v, 11, 0.07, 1), 0.5 * web(u, v, 23, 0.09, 2))),
    Field.paint(size, (u, v) =>
      Math.max(thread(u, v, 5, 0.09, 0), 0.75 * thread(u, v, 11, 0.1, 1), 0.5 * thread(u, v, 19, 0.12, 2)),
    ),
    Field.paint(size, (u, v) => web(u, v, 5, 0.38, 0)),
  ]);
}
