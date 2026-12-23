/**
 * 探针网格的布局：几层同样大小的格子套在相机周围，每外一层间距翻倍。
 * 数字和编号方式与 shaders/probes/grid.wgsl 一致。
 */
export type Cell = readonly [number, number, number];

export const CASCADES = 4;
export const PROBE_COUNTS: Cell = [24, 12, 24];
export const PROBES_PER_CASCADE = PROBE_COUNTS[0] * PROBE_COUNTS[1] * PROBE_COUNTS[2];
export const TOTAL_PROBES = CASCADES * PROBES_PER_CASCADE;
/** 最内层的间距，米。穹顶下、炉膛里都能摊到几层探针。 */
const FINEST_SPACING = 0.8;

/** 给雾和粒子用的辐照度体：以相机为中心，按体素对齐。 */
export const VOLUME_COUNTS: Cell = [48, 20, 48];
export const VOXEL_SIZE = 1.6;

/** 图集里每个探针一格的边长，含一圈边框。 */
export const IRRADIANCE_TILE = 8;
export const VISIBILITY_TILE = 16;

export function atlasSize(tile: number): readonly [number, number] {
  return [PROBE_COUNTS[0] * PROBE_COUNTS[1] * tile, PROBE_COUNTS[2] * tile];
}

export function probeSpacing(cascade: number): number {
  return FINEST_SPACING * 2 ** cascade;
}

/** 这一层最小角的格子坐标。只按整格移动，探针在世界里的位置因此不变。 */
export function cascadeBase(cascade: number, camera: ArrayLike<number>, lowestGround: number): Cell {
  return lowestCorner(PROBE_COUNTS, probeSpacing(cascade), camera, lowestGround);
}

/** 辐照度体最小角在世界里的位置。 */
export function volumeOrigin(camera: ArrayLike<number>, lowestGround: number): number[] {
  return lowestCorner(VOLUME_COUNTS, VOXEL_SIZE, camera, lowestGround).map((cell) => cell * VOXEL_SIZE);
}

/** 套在相机周围的一块格子的最小角。地底下没有东西可照，竖直方向只伸到最低的地面下面一格。 */
function lowestCorner(counts: Cell, spacing: number, camera: ArrayLike<number>, lowestGround: number): Cell {
  const centered = (axis: 0 | 1 | 2): number => Math.round(camera[axis] / spacing) - counts[axis] / 2;
  const belowGround = Math.ceil(lowestGround / spacing) - 1;
  return [centered(0), Math.max(centered(1), belowGround), centered(2)];
}

/** 世界格子坐标 → 全局探针编号。 */
export function probeIndex(cascade: number, cell: Cell): number {
  const [x, y, z] = cell.map((value, axis) => wrap(value, PROBE_COUNTS[axis]));
  return cascade * PROBES_PER_CASCADE + x + PROBE_COUNTS[0] * (y + PROBE_COUNTS[1] * z);
}

export function cellsOf(base: Cell): Cell[] {
  const cells: Cell[] = [];
  for (let z = 0; z < PROBE_COUNTS[2]; z++) {
    for (let y = 0; y < PROBE_COUNTS[1]; y++) {
      for (let x = 0; x < PROBE_COUNTS[0]; x++) cells.push([base[0] + x, base[1] + y, base[2] + z]);
    }
  }
  return cells;
}

export function containsCell(base: Cell, cell: Cell): boolean {
  return cell.every((value, axis) => value >= base[axis] && value < base[axis] + PROBE_COUNTS[axis]);
}

function wrap(value: number, count: number): number {
  return ((value % count) + count) % count;
}
