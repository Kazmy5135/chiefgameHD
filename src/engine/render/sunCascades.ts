import { mat4, vec3, type Mat4 } from 'wgpu-matrix';
import type { CameraState } from './view.ts';

/** 与 shadows.wgsl 的 SUN_CASCADES 一致。 */
export const SUN_CASCADES = 4;
/** 站在水面高度时影子画到多远，米。相机每高一米就多画一米，俯瞰时整个场景都有影子。 */
const SHADOW_DISTANCE = 110;
/** 级联边界：0 均匀，1 对数。对数让近处更精细。 */
const LOGARITHMIC = 0.8;
/** 朝光源方向多包这么远，高处的桥和烟囱也能投影。 */
const CASTER_DISTANCE = 80;

export interface SunCascade {
  readonly camera: CameraState;
  readonly matrix: Mat4;
  readonly split: number;
  readonly texelSize: number;
}

/** 每级用包住视锥切片的球定范围，再按纹素取整，相机转动时阴影边缘不会爬动。 */
export function computeCascades(
  camera: CameraState,
  sunDirection: ArrayLike<number>,
  size: number,
): SunCascade[] {
  const near = camera.projection[14];
  const reach = SHADOW_DISTANCE + Math.max(0, camera.position[1]);
  const sun = vec3.normalize([sunDirection[0], sunDirection[1], sunDirection[2]]);
  const splits = Array.from({ length: SUN_CASCADES }, (_, i) => {
    const t = (i + 1) / SUN_CASCADES;
    const logarithmic = near * (reach / near) ** t;
    return logarithmic * LOGARITHMIC + (near + (reach - near) * t) * (1 - LOGARITHMIC);
  });
  return splits.map((split, i) => createCascade(camera, sun, i === 0 ? near : splits[i - 1], split, size));
}

function createCascade(
  camera: CameraState,
  sun: Float32Array,
  near: number,
  far: number,
  size: number,
): SunCascade {
  const { center, radius } = sliceBounds(camera, near, far);
  const texelSize = (radius * 2) / size;
  const up = Math.abs(sun[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0];
  const orientation = mat4.lookAt(sun, [0, 0, 0], up);
  const local = vec3.transformMat4(center, orientation);
  local[0] = Math.round(local[0] / texelSize) * texelSize;
  local[1] = Math.round(local[1] / texelSize) * texelSize;
  const snapped = vec3.transformMat4(local, mat4.inverse(orientation));

  const position = vec3.addScaled(snapped, sun, radius + CASTER_DISTANCE);
  const view = mat4.lookAt(position, snapped, up);
  // 远近对调就是反向深度
  const projection = mat4.ortho(-radius, radius, -radius, radius, radius * 2 + CASTER_DISTANCE, 0);
  return {
    camera: { position, view, projection },
    matrix: mat4.multiply(projection, view),
    split: far,
    texelSize,
  };
}

/** 视锥在 near–far 之间那一段的包围球。半径取整，避免浮点误差让它逐帧变化。 */
function sliceBounds(
  camera: CameraState,
  near: number,
  far: number,
): { center: Float32Array; radius: number } {
  const tangent = Math.hypot(1 / camera.projection[0], 1 / camera.projection[5]);
  // 球心在视线上，到近端角和远端角等距；视角很宽时退到远端截面
  const depth = Math.min(far, ((near + far) * (1 + tangent * tangent)) / 2);
  const radius = Math.hypot(far - depth, far * tangent);
  const cameraWorld = mat4.inverse(camera.view);
  const center = vec3.transformMat4([0, 0, -depth], cameraWorld) as Float32Array;
  return { center, radius: Math.ceil(radius * 16) / 16 };
}
