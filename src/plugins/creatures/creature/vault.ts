import { type Vec3, vec3 } from '../math/vector.ts';
import type { Hold, Wall } from './holds.ts';
import type { SlotPose } from './slots.ts';

/** 一道拱的里面：原点在拱脚正中的水面，拱朝 +Z 开口，往左右落脚。单位米。 */
export interface VaultShape {
  /** 半个净宽。 */
  readonly half: number;
  /** 直墙多高开始起拱。 */
  readonly spring: number;
  /** 从起拱的地方到拱顶多高。 */
  readonly rise: number;
}

/** 从拱顶往两边每隔这么多弧度一个抓点，一侧这么多个。 */
const STEP = 0.2;
const STEPS = 7;
/** 梢部贴着拱面往前指到这么远的地方，弧度。 */
const LEAD = 0.28;
/** 拱口正面的抓点比拱圈再往外多少，米；从哪个角度起，每隔多少弧度一个，一侧几个。 */
const OVERHANG = 0.55;
const RIM_FROM = 0.5;
const RIM_STEP = 0.12;
const RIM_STEPS = 9;

/** 拱里面一点，angle 从拱顶量起，弧度；过了起拱线就顺着直墙往下。 */
export function vaultPoint({ half, spring, rise }: VaultShape, angle: number, z: number): Vec3 {
  const beyond = Math.max(0, Math.abs(angle) - Math.PI / 2);
  const bent = Math.sign(angle) * (Math.abs(angle) - beyond);
  return [Math.sin(bent) * half, spring + Math.cos(bent) * rise - (beyond > 0 ? 1 : 0), z];
}

/** 拱口正面的抓点，front 是最凸出的那个面：腕从拱里绕出来，搭过拱圈垂在墙面前。 */
export function vaultRimHolds({ half, spring, rise }: VaultShape, front: number): Hold[] {
  const outer = { half: half + OVERHANG, spring, rise: rise + OVERHANG };
  return Array.from({ length: RIM_STEPS }, (_, i) => RIM_FROM + i * RIM_STEP).flatMap((angle) =>
    [-1, 1].map((side) => {
      const position = vaultPoint(outer, side * angle, front);
      const ahead = vaultPoint(outer, side * (angle + LEAD), front);
      const along = vec3.normalize(vec3.sub(ahead, position));
      return { kind: 'rim', position, normal: [0, 0, 1], along };
    }),
  );
}

/** 拱肚上能抓的点，一排排沿着进深放在 rows 这几处。 */
export function vaultHolds(shape: VaultShape, rows: readonly number[]): Hold[] {
  const holds: Hold[] = [];
  for (const z of rows) {
    for (let step = 1; step <= STEPS; step++) {
      for (const side of [-1, 1]) {
        const position = vaultPoint(shape, side * step * STEP, z);
        // 拱是往里凹的：沿切线走梢部会插进石头，要朝前面那一点走。
        const ahead = vaultPoint(shape, side * (step * STEP + LEAD), z);
        const along = vec3.normalize(vec3.sub(ahead, position));
        // 表面朝拱里：把往下走的方向在拱的平面里转 90 度。
        holds.push({ kind: 'arch', position, normal: [along[1] * side, -along[0] * side, 0], along });
      }
    }
  }
  return holds;
}

/** 拱的石头，进深从 back 到 front。钻进去的推回拱里；离拱口更近就推到拱口外面。 */
export function vaultWall(
  { half, spring, rise }: VaultShape,
  [back, front]: readonly [number, number],
): Wall {
  return {
    clear(point, margin) {
      const [x, y, z] = point;
      if (z <= back - margin || z >= front + margin) return;
      const over = Math.max(0, y - spring);
      const outward = Math.sqrt((x / (half - margin)) ** 2 + (over / (rise - margin)) ** 2);
      if (outward <= 1) return;
      const inside = [x / outward, y - over + over / outward, z];
      const mouth = z - back < front - z ? back - margin : front + margin;
      if (Math.abs(mouth - z) < vec3.distance(point, inside)) point[2] = mouth;
      else vec3.copy(inside, point);
    },
  };
}

/** 挂在拱正中的位置：根离水面 height，能往左右各挪 slide。 */
export function vaultSeat(height: number, slide: number): SlotPose {
  return { position: [0, height, 0], up: [0, 1, 0], forward: [0, 0, 1], rail: [slide, 0, 0] };
}
