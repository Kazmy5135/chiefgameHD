import { readFileSync } from 'node:fs';
import path from 'node:path';
import { mat4, vec3, type Mat4 } from 'wgpu-matrix';
import { applyModelSet } from '../../src/app/modelSet.ts';
import { computeGlobals, createRestPose } from '../../src/engine/animation/pose.ts';
import { parseGlb } from '../../src/engine/assets/gltfLoader.ts';
import type { ModelAsset } from '../../src/engine/assets/model.ts';
import { ContentLibrary } from '../../src/engine/content/contentLibrary.ts';
import type { Entity, World } from '../../src/engine/ecs/world.ts';
import { Model, Parent, Solid, WorldMatrix } from '../../src/engine/scene/components.ts';
import { Creature } from '../../src/plugins/creatures/index.ts';
import { ROOT } from './paths.ts';
import { readContentFiles } from './content.ts';

/** 在这几个高度上横着切，米：台面上的怪和蹚水的蟹，身子都在这一段。 */
const LEVELS = [0.9, 1.2, 1.5, 1.8];
/** 切出来的轮廓落进多大的格子，米。 */
const CELL = 0.25;
/** 盒子比模型小这么多以内算包住了，米：圆的东西用方盒子拼，边上总差一点。 */
const SLACK = 0.35;
/** 粗一级的网格和原样差得不到这么多就用它，切得快，米。 */
const LOD_ERROR = 0.05;

/** 模型上没有碰撞盒的一处。 */
export interface BareSpot {
  readonly model: string;
  /** 水平方向的范围，米：[最小 x, 最小 z, 最大 x, 最大 z]。 */
  readonly bounds: readonly [number, number, number, number];
}

/** 场景配置，模型换成某套正式的。 */
export function readDressedContent(set: string): ContentLibrary {
  return new ContentLibrary(applyModelSet(readContentFiles(), set));
}

/**
 * 场景里从 0.9 米一直立到 1.8 米、又没有 Solid 包着的地方。怪和人只认 Solid，这些地方会直接穿过去。
 * 世界矩阵要先算好；怪物会走开，不看。
 */
export async function findBareBulk(world: World): Promise<BareSpot[]> {
  const solids = [...world.query(Solid, WorldMatrix)].map(([, { size }, { current }]) => ({
    size,
    inverse: mat4.inverse(current),
  }));
  const isCovered = (point: readonly number[]): boolean =>
    solids.some(({ size, inverse }) =>
      vec3.transformMat4(point, inverse).every((value, axis) => Math.abs(value) <= size[axis] / 2 + SLACK),
    );
  const placed = [...world.query(Model, WorldMatrix)].flatMap(([entity, { gltf }, { current }]) =>
    gltf === undefined || isOnCreature(world, entity) ? [] : [{ gltf, matrix: current }],
  );
  const assets = new Map<string, ModelAsset>();
  for (const { gltf } of placed) if (!assets.has(gltf)) assets.set(gltf, await readModel(gltf));
  return placed.flatMap(({ gltf, matrix }) => {
    const cells = new Map<string, number>();
    slice(assets.get(gltf)!, matrix, (x, level, z) => {
      if (isCovered([x, LEVELS[level], z])) return;
      const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
      cells.set(key, (cells.get(key) ?? 0) | (1 << level));
    });
    return standingClusters(cells).map((bounds) => ({ model: gltf, bounds }));
  });
}

function isOnCreature(world: World, entity: Entity): boolean {
  for (let at: Entity | undefined = entity; at !== undefined; at = world.get(at, Parent))
    if (world.get(at, Creature)) return true;
  return false;
}

function readModel(gltf: string): Promise<ModelAsset> {
  return parseGlb(new Uint8Array(readFileSync(path.join(ROOT, 'public/assets', gltf))), gltf);
}

/** 用几个水平面切模型，沿切出来的每段线每隔小半格报一个点。 */
function slice(asset: ModelAsset, matrix: Mat4, mark: (x: number, level: number, z: number) => void): void {
  const globals = new Float32Array(asset.nodes.length * 16);
  computeGlobals(asset, createRestPose(asset), globals);
  asset.nodes.forEach(({ primitives, lods = [] }, index) => {
    const toWorld = mat4.multiply(matrix, globals.subarray(index * 16, index * 16 + 16));
    const coarse = lods.findLast(({ error }) => error < LOD_ERROR);
    for (const { positions, indices } of coarse?.primitives ?? primitives) {
      const points = new Float32Array(positions.length);
      for (let i = 0; i < positions.length; i += 3)
        points.set(vec3.transformMat4(positions.subarray(i, i + 3), toWorld), i);
      for (let i = 0; i < indices.length; i += 3) sliceTriangle(points, indices.subarray(i, i + 3), mark);
    }
  });
}

function sliceTriangle(
  points: Float32Array,
  corners: Uint32Array,
  mark: (x: number, level: number, z: number) => void,
): void {
  LEVELS.forEach((height, level) => {
    const cuts: [number, number][] = [];
    for (let k = 0; k < 3; k++) {
      const [a, b] = [corners[k] * 3, corners[(k + 1) % 3] * 3];
      if (points[a + 1] < height === points[b + 1] < height) continue;
      const t = (height - points[a + 1]) / (points[b + 1] - points[a + 1]);
      cuts.push([
        points[a] + (points[b] - points[a]) * t,
        points[a + 2] + (points[b + 2] - points[a + 2]) * t,
      ]);
    }
    if (cuts.length < 2) return;
    const [[fromX, fromZ], [toX, toZ]] = cuts;
    const count = Math.ceil(Math.hypot(toX - fromX, toZ - fromZ) / (CELL / 2)) || 1;
    for (let i = 0; i <= count; i++)
      mark(fromX + ((toX - fromX) * i) / count, level, fromZ + ((toZ - fromZ) * i) / count);
  });
}

/** 相邻的格子连成一片；几个高度都切到的那片才是立着的，横着架过去的管子不算。 */
function standingClusters(cells: ReadonlyMap<string, number>): BareSpot['bounds'][] {
  const left = new Set(cells.keys());
  const found: BareSpot['bounds'][] = [];
  for (const first of cells.keys()) {
    if (!left.delete(first)) continue;
    const queue = [first];
    let levels = 0;
    let [minX, minZ, maxX, maxZ] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
      levels |= cells.get(key)!;
      const [x, z] = key.split(',').map(Number);
      [minX, minZ, maxX, maxZ] = [Math.min(minX, x), Math.min(minZ, z), Math.max(maxX, x), Math.max(maxZ, z)];
      for (const dx of [-1, 0, 1])
        for (const dz of [-1, 0, 1]) {
          const next = `${x + dx},${z + dz}`;
          if (left.delete(next)) queue.push(next);
        }
    }
    if (levels === (1 << LEVELS.length) - 1)
      found.push([minX * CELL, minZ * CELL, (maxX + 1) * CELL, (maxZ + 1) * CELL]);
  }
  return found;
}
