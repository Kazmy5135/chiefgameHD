/** 以相机为圆心的水面网格：近处密、往外按指数变疏，一直铺到地平线。顶点位置由着色器算。 */
export interface RadialGrid {
  readonly rings: number;
  readonly segments: number;
  readonly indices: Uint32Array<ArrayBuffer>;
  /** 圈 i 的半径 = spacing / growth · (e^(growth · i) - 1)。 */
  readonly growth: number;
}

export function buildRadialGrid(
  rings: number,
  segments: number,
  spacing: number,
  radius: number,
): RadialGrid {
  const indices = new Uint32Array(rings * segments * 6);
  let cursor = 0;
  for (let ring = 0; ring < rings; ring++) {
    for (let segment = 0; segment < segments; segment++) {
      const next = (segment + 1) % segments;
      const [a, b] = [ring * segments + segment, ring * segments + next];
      const [c, d] = [a + segments, b + segments];
      indices.set([a, b, c, b, d, c], cursor);
      cursor += 6;
    }
  }
  return { rings, segments, indices, growth: solveGrowth(rings, spacing, radius) };
}

/** 二分求出让最外圈正好落在 radius 的增长率。 */
function solveGrowth(rings: number, spacing: number, radius: number): number {
  let [low, high] = [1e-6, 1];
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if ((spacing / middle) * Math.expm1(middle * rings) < radius) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}
