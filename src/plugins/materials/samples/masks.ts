import type { MeshPrimitive } from '#engine';

export type Point3 = readonly [number, number, number];

/** 顶点色四个通道，含义见 content/materials/README.md 第 2 节。 */
export interface Masks {
  /** 平均曲率，1/米，外凸为正。 */
  readonly curvature?: number;
  readonly openness?: number;
  readonly part?: number;
  readonly near?: number;
}

/** 给每个顶点按位置和法线算一份顶点色。 */
export function paintMasks(
  primitive: MeshPrimitive,
  masksAt: (position: Point3, normal: Point3) => Masks,
): MeshPrimitive {
  const colors = new Float32Array((primitive.positions.length / 3) * 4);
  for (let i = 0; i < colors.length / 4; i++) {
    const position = primitive.positions.subarray(i * 3, i * 3 + 3) as unknown as Point3;
    const normal = primitive.normals.subarray(i * 3, i * 3 + 3) as unknown as Point3;
    const { curvature = 0, openness = 1, part = 0, near = 0 } = masksAt(position, normal);
    colors.set([0.5 + 0.5 * clamp(curvature * 0.02, -1, 1), openness, part, near], i * 4);
  }
  return { ...primitive, colors };
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
