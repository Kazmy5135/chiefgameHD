import { Field } from '../field.ts';
import { packRelief, type PackedTexture } from '../packing.ts';
import { smoothstep, TileNoise } from '../tileNoise.ts';

const SIZE = 1024;

/** 木板，一张约 1 米，木纹顺着 V：年轮条纹、泡开的软木槽、顺纹的裂口。 */
export function wood(): PackedTexture {
  const noise = new TileNoise(53);
  return packRelief(
    Field.paint(SIZE, (u, v) => {
      const drift = 0.022 * noise.fractal(u, v, 3, 2, { octaves: 2 });
      const knot = noise.spots(u, v, 4, 0.12, 0.3);
      const swirl = 0.02 * Math.exp(-((knot.distance / 2) ** 2));
      const across = u + drift + swirl;
      const rings = 0.42 * noise.ridge(across, v, 26, 1, { octaves: 2 });
      const fibre = 0.22 * noise.fractal(across, v, 110, 3, { octaves: 3, gain: 0.7 });
      const split = noise.ridge(across, v, 9, 1, { octaves: 2, gain: 0.35 });
      const broken = smoothstep(-0.1, 0.35, noise.fractal(u, v, 6, 3, { octaves: 2 }));
      const eye = 0.35 * smoothstep(1, 0.5, knot.distance);
      return rings + fibre - 0.9 * smoothstep(0.95, 1, split) * broken - eye;
    }),
  );
}

/** 凿过的石头，一张约 1.5 米：崩口、斜着的凿痕、麻坑、细裂纹。 */
export function stone(): PackedTexture {
  const noise = new TileNoise(59);
  return packRelief(
    Field.paint(SIZE, (u, v) => {
      const mass = 1.3 * noise.fractal(u, v, 4, 4, { octaves: 7, gain: 0.55 });
      const [warpU, warpV] = noise.warp(u, v, 0.09, 6);
      const facet = noise.cells(warpU, warpV, 8);
      const chipped = 0.3 * facet.id * smoothstep(0, 0.3, facet.second - facet.nearest);
      const struck = 0.12 * noise.fractal(u + v, u - v + 1, 26, 5, { octaves: 2 });
      const pits = 0.12 * smoothstep(1, 0.4, noise.spots(warpU, warpV, 44, 0.34, 0.4).distance);
      const crack = 0.16 * smoothstep(0.93, 1, noise.ridge(u, v, 3, 3, { octaves: 5, gain: 0.6 }));
      return mass + chipped + struck - pits - crack;
    }),
  );
}

/** 淤泥和焦油，一张约 1.2 米：圆润的鼓包、流动时起的皱、破掉的气泡留下的环。 */
export function sludge(): PackedTexture {
  const noise = new TileNoise(61);
  return packRelief(
    Field.paint(SIZE, (u, v) => {
      const [slowU, slowV] = noise.warp(u, v, 0.09, 3);
      const lumps = 0.8 * noise.fractal(slowU, slowV, 4, 4, { octaves: 3, gain: 0.42 });
      // 被推挤出来的厚褶：背是圆的，长短不一，一片有一片没有
      const pushed = smoothstep(-0.05, 0.35, noise.fractal(v, u, 3, 3, { octaves: 2 }));
      const [foldU, foldV] = noise.warp(slowU, slowV, 0.05, 6);
      const fold = 0.2 * pushed * noise.ridge(foldU, foldV, 3, 7, { octaves: 2, gain: 0.5 }) ** 2;
      const [skinU, skinV] = noise.warp(u, v, 0.03, 8);
      const skin = 0.035 * (1 - pushed) * noise.ridge(skinU, skinV, 14, 9, { octaves: 2 });
      const large = bubble(noise, skinU, skinV, 5, 0.3);
      const small = bubble(noise, skinV, skinU, 16, 0.18);
      return lumps + fold + skin + large + 0.35 * small + 0.02 * noise.fractal(u, v, 60, 60, { octaves: 2 });
    }),
  );
}

/** 气泡破掉留下的一圈软边和中间的浅坑。 */
function bubble(noise: TileNoise, u: number, v: number, frequency: number, share: number): number {
  const { distance, id } = noise.spots(u, v, frequency, 0.36, share);
  const rim = Math.exp(-(((distance - 0.8) / 0.18) ** 2));
  return 0.1 * rim * id - 0.05 * smoothstep(0.8, 0.3, distance);
}

/** 三股麻绳，一张正好绕一圈、长一个周长：股、纱、毛三层。 */
export function rope(): PackedTexture {
  const noise = new TileNoise(67);
  const strands = 3;
  return packRelief(
    Field.paint(SIZE, (u, v) => {
      const lay = (u + v) * strands;
      const across = (lay - Math.floor(lay)) * 2 - 1;
      const strand = Math.sqrt(Math.max(0, 1 - across * across));
      const yarn = Math.abs(Math.sin(Math.PI * (u * 14 - v * 7 + 0.35 * across)));
      const fibre = noise.fractal(u + v, v - u + 1, 90, 6, { octaves: 2 });
      return strand + 0.13 * yarn ** 0.7 * strand + 0.07 * fibre;
    }),
  );
}
