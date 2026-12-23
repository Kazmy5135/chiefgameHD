import { z } from 'zod';
import { triple } from '../content/values.ts';
import { GeometryBuilder, singleNodeModel, type Point3 } from './geometry.ts';
import type { ModelGenerators } from './modelGenerators.ts';

const TAU = Math.PI * 2;
const segments = (count: number): z.ZodDefault<z.ZodNumber> => z.number().int().min(3).default(count);

/** 引擎自带的基本形状。UV 一律以米为单位，图案密度不随尺寸变。 */
export function registerBasicShapes(generators: ModelGenerators): void {
  generators.register('sphere', {
    params: z.strictObject({ radius: z.number().positive(), segments: segments(64) }),
    build: ({ radius, segments }) =>
      singleNodeModel('sphere', [
        new GeometryBuilder()
          .grid(segments, segments >> 1, (u, v) => {
            const [longitude, latitude] = [u * TAU, (v - 0.5) * Math.PI];
            const ring = Math.cos(latitude);
            const normal: Point3 = [
              Math.sin(longitude) * ring,
              Math.sin(latitude),
              Math.cos(longitude) * ring,
            ];
            return { normal, position: scale(normal, radius), uv: [u * TAU * radius, v * Math.PI * radius] };
          })
          .build(),
      ]),
  });

  generators.register('box', {
    params: z.strictObject({ size: triple }),
    build: ({ size }) => singleNodeModel('box', [buildBox(size)]),
  });

  generators.register('plane', {
    params: z.strictObject({ size: z.tuple([z.number(), z.number()]) }),
    build: ({ size: [width, depth] }) =>
      singleNodeModel('plane', [
        new GeometryBuilder()
          .grid(1, 1, (u, v) => ({
            position: [(u - 0.5) * width, 0, (0.5 - v) * depth],
            normal: [0, 1, 0],
            uv: [u * width, v * depth],
          }))
          .build(),
      ]),
  });

  generators.register('cylinder', {
    params: z.strictObject({
      radiusTop: z.number().min(0),
      radiusBottom: z.number().min(0),
      height: z.number().positive(),
      segments: segments(48),
      open: z.boolean().default(false),
    }),
    build: (params) => singleNodeModel('cylinder', [buildCylinder(params)]),
  });
}

function buildBox([width, height, depth]: Point3): ReturnType<GeometryBuilder['build']> {
  const builder = new GeometryBuilder();
  const half = [width / 2, height / 2, depth / 2];
  // 每个面：法线轴、右方向轴和正负，上方向由叉乘得到
  const faces: [normal: Point3, right: Point3, up: Point3][] = [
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
  ];
  for (const [normal, right, up] of faces) {
    const extent = (axis: Point3): number =>
      Math.abs(axis[0] * half[0] + axis[1] * half[1] + axis[2] * half[2]);
    builder.grid(1, 1, (u, v) => {
      const [s, t] = [u * 2 - 1, v * 2 - 1];
      const at = (k: 0 | 1 | 2): number => (normal[k] + right[k] * s + up[k] * t) * half[k];
      return { normal, position: [at(0), at(1), at(2)], uv: [u * 2 * extent(right), v * 2 * extent(up)] };
    });
  }
  return builder.build();
}

interface CylinderShape {
  readonly radiusTop: number;
  readonly radiusBottom: number;
  readonly height: number;
  readonly segments: number;
  readonly open: boolean;
}

function buildCylinder(shape: CylinderShape): ReturnType<GeometryBuilder['build']> {
  const { radiusTop, radiusBottom, height, segments, open } = shape;
  const slope = (radiusBottom - radiusTop) / height;
  const length = Math.hypot(1, slope);
  const builder = new GeometryBuilder().grid(segments, 1, (u, v) => {
    const [x, z] = [Math.sin(u * TAU), Math.cos(u * TAU)];
    const radius = radiusBottom + (radiusTop - radiusBottom) * v;
    return {
      position: [x * radius, (v - 0.5) * height, z * radius],
      normal: [x / length, slope / length, z / length],
      uv: [u * TAU * Math.max(radiusTop, radiusBottom), v * height],
    };
  });
  if (open) return builder.build();
  for (const [radius, side] of [
    [radiusTop, 1],
    [radiusBottom, -1],
  ] as const) {
    if (radius === 0) continue;
    builder.grid(segments, 1, (u, v) => {
      const angle = u * TAU * side;
      const [x, z] = [Math.sin(angle) * radius * (1 - v), Math.cos(angle) * radius * (1 - v)];
      return { position: [x, (side * height) / 2, z], normal: [0, side, 0], uv: [x, z] };
    });
  }
  return builder.build();
}

function scale([x, y, z]: Point3, factor: number): Point3 {
  return [x * factor, y * factor, z * factor];
}
