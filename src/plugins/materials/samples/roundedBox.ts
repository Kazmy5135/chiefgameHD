import type { GeometryBuilder } from '#engine';
import type { Point3 } from './masks.ts';

export interface RoundedBox {
  readonly center: Point3;
  readonly size: Point3;
  readonly radius: number;
}

const BEVEL_STEPS = 4;
const FLAT_STEP = 0.012;

/** 每一面：朝外的轴、U 轴、V 轴；U × V 等于朝外的方向。 */
const FACES: readonly (readonly [Point3, Point3, Point3])[] = [
  [
    [1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ],
  [
    [-1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
  ],
  [
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, -1],
  ],
  [
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, 1],
  ],
  [
    [0, 0, 1],
    [1, 0, 0],
    [0, 1, 0],
  ],
  [
    [0, 0, -1],
    [-1, 0, 0],
    [0, 1, 0],
  ],
];

/** 圆角方块。UV 是米，平面上的顶点够密，画得出铆钉根部那一圈。 */
export function addRoundedBox(builder: GeometryBuilder, { center, size, radius }: RoundedBox): void {
  for (const [out, right, up] of FACES) {
    const half = (axis: Point3): number => Math.abs(dot(axis, size)) / 2;
    const columns = spacing(half(right), radius);
    const rows = spacing(half(up), radius);
    const face = combine(out, half(out) - radius);
    builder.grid(columns.length - 1, rows.length - 1, (u, v) => {
      const across = columns[Math.round(u * (columns.length - 1))];
      const along = rows[Math.round(v * (rows.length - 1))];
      const core = add(face, add(combine(right, across.core), combine(up, along.core)));
      const normal = normalize(add(out, add(combine(right, across.lean), combine(up, along.lean))));
      return {
        position: add(center, add(core, combine(normal, radius))),
        normal,
        uv: [across.length, along.length],
      };
    });
  }
}

/** 圆角处的平均曲率；平面上是 0。 */
export function boxCurvature(normal: Point3, radius: number): number {
  const bends = normal.filter((component) => Math.abs(component) > 0.02).length - 1;
  return bends / (2 * radius);
}

interface Station {
  /** 圆角球心在这条轴上的位置。 */
  readonly core: number;
  /** 法线往这条轴歪多少（正切）。 */
  readonly lean: number;
  /** 沿表面走过的长度。 */
  readonly length: number;
}

function spacing(half: number, radius: number): Station[] {
  const flat = half - radius;
  const steps = Math.max(1, Math.round((2 * flat) / FLAT_STEP));
  const bend = (step: number, side: number): Station => {
    const angle = (step / BEVEL_STEPS) * (Math.PI / 4);
    return { core: side * flat, lean: side * Math.tan(angle), length: side * (flat + radius * angle) };
  };
  const bends = Array.from({ length: BEVEL_STEPS }, (_, i) => BEVEL_STEPS - i);
  return [
    ...bends.map((step) => bend(step, -1)),
    ...Array.from({ length: steps + 1 }, (_, i) => {
      const position = flat * ((2 * i) / steps - 1);
      return { core: position, lean: 0, length: position };
    }),
    ...bends.reverse().map((step) => bend(step, 1)),
  ];
}

function dot(a: Point3, b: Point3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function add(a: Point3, b: Point3): Point3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function combine(axis: Point3, amount: number): Point3 {
  return [axis[0] * amount, axis[1] * amount, axis[2] * amount];
}

function normalize(vector: Point3): Point3 {
  return combine(vector, 1 / Math.hypot(...vector));
}
