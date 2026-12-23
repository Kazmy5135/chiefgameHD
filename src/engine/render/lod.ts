import { mat4, vec3, type Mat4 } from 'wgpu-matrix';
import type { World } from '../ecs/world.ts';
import { ModelInstance, WorldMatrix, type ModelInstanceData } from '../scene/components.ts';
import type { RenderPrimitive } from './renderPrimitive.ts';
import type { CameraState, Sphere } from './view.ts';

/** 换回更细的一级时放宽这么多，相机停在分界上才不会来回跳。 */
const HYSTERESIS = 1.25;
/** 相机贴到包围球上时按这么远算，米。 */
const MIN_DISTANCE = 0.05;

/** 一个带网格的节点，由细到粗的几级，每帧只画其中一级。 */
export interface LodGroup {
  readonly node: number;
  /** 网格空间的包围球。 */
  readonly bounds: Sphere;
  readonly levels: readonly LodLevel[];
  /** 这一帧画 levels 的第几个。 */
  current: number;
}

export interface LodLevel {
  /** 和最细一级最多差多少，米。 */
  readonly error: number;
  readonly primitives: readonly RenderPrimitive[];
}

export interface LodView {
  readonly camera: CameraState;
  /** 画面高多少像素。 */
  readonly height: number;
  /** 偏差投到画面上不超过几个像素就可以换粗。 */
  readonly maxPixelError: number;
  /** 刚切过镜头，不看上一帧用的是哪一级，截图才能重现。 */
  readonly isCut: boolean;
}

/** 按主相机给每个节点选一级；阴影等别的视角跟着用同一级，影子才和物体对得上。 */
export function selectLods(world: World, view: LodView): void {
  for (const [, { current: matrix }, model] of world.query(WorldMatrix, ModelInstance)) {
    for (const group of model.lodGroups) {
      if (group.levels.length > 1)
        group.current = selectLevel(group, groupMatrix(matrix, model, group), view);
    }
  }
}

/** 这一帧要画的。 */
export function activePrimitives({ lodGroups }: ModelInstanceData): RenderPrimitive[] {
  return lodGroups.flatMap(({ levels, current }) => levels[current].primitives);
}

function selectLevel({ bounds, levels, current }: LodGroup, matrix: Mat4, view: LodView): number {
  const { camera, height, maxPixelError, isCut } = view;
  const scale = Math.max(...mat4.getScaling(matrix));
  const center = vec3.transformMat4([bounds[0], bounds[1], bounds[2]], matrix);
  const toSurface = vec3.distance(center, Array.from(camera.position)) - bounds[3] * scale;
  // 投影矩阵第二行是 1 / tan(半视角)
  const pixelsPerMeter = (height * camera.projection[5]) / (2 * Math.max(MIN_DISTANCE, toSurface));
  const pixelError = (level: number): number => levels[level].error * scale * pixelsPerMeter;
  // 矩阵坏了一级也挑不出来，就用最细的，别让整局停住
  const wanted = Math.max(
    0,
    levels.findLastIndex((_, level) => pixelError(level) <= maxPixelError),
  );
  const keepsCurrent = !isCut && wanted < current && pixelError(current) <= maxPixelError * HYSTERESIS;
  return keepsCurrent ? current : wanted;
}

/** 蒙皮网格的顶点已经在模型空间。 */
function groupMatrix(world: Mat4, { asset, globals }: ModelInstanceData, { node }: LodGroup): Mat4 {
  if (asset.nodes[node].skin !== undefined) return world;
  return mat4.multiply(world, globals.subarray(node * 16, node * 16 + 16));
}
