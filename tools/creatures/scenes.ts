import type { Hold } from '../../src/plugins/creatures/creature/holds.ts';
import type { SlotPose } from '../../src/plugins/creatures/creature/slots.ts';
import type { Box, ShelterBox } from '../../src/plugins/creatures/creature/surroundings.ts';

/** 简图里的布景：只画线框，不参与模拟。 */
export type Outline = readonly (readonly number[])[];

/** 一处地方：能待的位置、能抓的点、能躲雨的盒子。尺寸都照设计稿 2.5。 */
export interface Scene {
  readonly slots?: readonly { readonly kind: string; readonly pose: SlotPose }[];
  readonly holds?: readonly Hold[];
  readonly shelters?: readonly ShelterBox[];
  /** 走不进去的：桥墩。 */
  readonly solids?: readonly Box[];
  readonly outlines: readonly Outline[];
  /** 怪物出场占哪类位置。 */
  readonly slot?: string;
  /** 平常的取景。 */
  readonly shot?: Framing;
}

export interface Framing {
  readonly eye: readonly number[];
  readonly target: readonly number[];
  /** 竖直视角，弧度。 */
  readonly fov?: number;
}

/** 旧王的桥拱：净宽 16，起拱 5，拱顶 12，进深 7。原点在旧王脚下的水面，拱朝 +Z。 */
const ARCH = { half: 8, spring: 5, rise: 7, back: -4.5, front: 2.5 };

function archPoint(angle: number, z: number): number[] {
  return [Math.sin(angle) * ARCH.half, ARCH.spring + Math.cos(angle) * ARCH.rise, z];
}

function archHolds(): Hold[] {
  const holds: Hold[] = [];
  for (const z of [-3.6, -2.3, -1, 0.4, 1.8]) {
    for (let step = 1; step <= 7; step++) {
      for (const side of [-1, 1]) {
        const angle = side * step * 0.2;
        const position = archPoint(angle, z);
        // 拱是往里凹的：沿切线走梢部会插进石头，要朝前面那一点走。
        const ahead = archPoint(side * Math.min(Math.PI / 2, step * 0.2 + 0.28), z);
        if (step * 0.2 + 0.28 > Math.PI / 2) ahead[1] -= 1;
        const offset = ahead.map((value, axis) => value - position[axis]);
        const along = offset.map((value) => value / Math.hypot(...offset));
        // 表面朝拱里：把往下走的方向在拱的平面里转 90 度。
        const normal = [along[1] * side, -along[0] * side, 0];
        holds.push({ kind: 'arch', position, normal, along });
      }
    }
  }
  return holds;
}

function archOutline(z: number): Outline {
  const curve = Array.from({ length: 25 }, (_, i) => archPoint(((i - 12) / 12) * (Math.PI / 2), z));
  return [[-ARCH.half, 0, z], ...curve, [ARCH.half, 0, z]];
}

/** 两根横梁，离地 3.6，灯吊在底下沿着梁挪。 */
function beam(z: number, y: number, half: number): { kind: string; pose: SlotPose } {
  return {
    kind: 'beam',
    pose: { position: [0, y, z], up: [0, 1, 0], forward: [0, 0, 1], rail: [half, 0, 0] },
  };
}

/** 墙上的管口：mouth 是钻进去的位置，exit 是里头等着出来的位置，沿 rail 挪到口上。 */
const PIPE_DEPTH = 3.4;
function flange(x: number, y: number, z: number): { kind: string; pose: SlotPose }[] {
  const up = [0, 1, 0];
  return [
    { kind: 'pipe_mouth', pose: { position: [x, y, z], up, forward: [0, 0, -1], rail: [0, 0, -PIPE_DEPTH] } },
    {
      kind: 'pipe_exit',
      pose: { position: [x, y, z - PIPE_DEPTH], up, forward: [0, 0, 1], rail: [0, 0, PIPE_DEPTH] },
    },
  ];
}

const ring = (x: number, y: number, z: number, radius: number): Outline =>
  Array.from({ length: 17 }, (_, i) => {
    const angle = (i / 16) * 2 * Math.PI;
    return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, z];
  });

export const SCENES = {
  open: { outlines: [] },
  arch: {
    slot: 'throne',
    slots: [
      {
        kind: 'throne',
        // 旧王的根在站姿的地面上，挂起来离水面 3 米。
        pose: { position: [0, 3, 0], up: [0, 1, 0], forward: [0, 0, 1], rail: [1.5, 0, 0] },
      },
    ],
    holds: archHolds(),
    shelters: [{ min: [-8, -1, ARCH.back], max: [8, 12, ARCH.front] }],
    // 桥墩宽 4，墩面就是拱的两条边。
    solids: [-1, 1].map((side) => ({
      min: [side * (ARCH.half + 2) - 2, -2, ARCH.back],
      max: [side * (ARCH.half + 2) + 2, 12, ARCH.front],
    })),
    outlines: [archOutline(ARCH.back), archOutline(ARCH.front)],
    shot: { eye: [9, 5, 22], target: [0, 5.6, 0], fov: 0.72 },
  },
  beams: {
    slot: 'beam',
    slots: [beam(0, 3.6, 4), beam(-4, 3.6, 4)],
    shelters: [{ min: [-4.5, 0, -5], max: [4.5, 3.7, 0.8] }],
    outlines: [0, -4].map((z) => [
      [-4.5, 3.6, z],
      [4.5, 3.6, z],
    ]),
    shot: { eye: [2.6, 2.3, 5.6], target: [0, 1.95, 0] },
  },
  flanges: {
    // 墙后头是锅炉肚子，淋不着雨。
    shelters: [{ min: [-6, 0, -12], max: [6, 3, -3.8] }],
    slots: [...flange(-3, 0.95, -4), ...flange(3, 1.0, -4)],
    outlines: [
      ring(-3, 0.95, -4, 0.2),
      ring(3, 1.0, -4, 0.2),
      [
        [-6, 0, -4],
        [-6, 2.5, -4],
        [6, 2.5, -4],
        [6, 0, -4],
      ],
    ],
  },
} as const satisfies Readonly<Record<string, Scene>>;

export type SceneName = keyof typeof SCENES;

/** 每种怪平常在哪出现，单看动作时从哪个状态起手；没列的在空地上。 */
export const HOME: Readonly<Record<string, { readonly scene: SceneName; readonly from?: string }>> = {
  eaves_sovereign: { scene: 'arch', from: 'hang' },
  roof_lamp: { scene: 'beams', from: 'stalk' },
  pipe_worm: { scene: 'flanges' },
};

/** 效果图 04 的机位，换算到以旧王脚下为原点。 */
export const SHOT_04: Framing = {
  eye: [5.4, 0.95, 30],
  target: [-0.2, 2.3, -1],
  fov: (43 * Math.PI) / 180,
};
