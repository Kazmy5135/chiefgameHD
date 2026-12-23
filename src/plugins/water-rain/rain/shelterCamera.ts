import type { CameraState } from '#engine';
import { mat4, vec3 } from 'wgpu-matrix';

/** 挡雨深度图罩住的范围，米；够装下整个场景的可见部分。 */
export const SHELTER_EXTENT = 96;
const HEIGHT = 60;
/** 相机走出这么远才挪窗口，免得每帧重画。 */
const SNAP = 8;

export interface ShelterCamera extends CameraState {
  /** 雨落下的单位方向。 */
  readonly rainDirection: readonly [number, number, number];
}

export function rainDirection(wind: ArrayLike<number>, fallSpeed: number): [number, number, number] {
  const [x, y, z] = vec3.normalize([wind[0], wind[1] - fallSpeed, wind[2]]);
  return [x, y, z];
}

/** 逆着雨往下看的正交相机，反向深度：离雨云近的是 1。 */
export function shelterCamera(
  eye: ArrayLike<number>,
  direction: readonly [number, number, number],
): ShelterCamera {
  const snap = (value: number): number => Math.round(value / SNAP) * SNAP;
  const center = [snap(eye[0]), 0, snap(eye[2])];
  const position = vec3.addScaled(center, direction, -HEIGHT);
  const view = mat4.lookAt(position, center, [0, 0, 1]);
  const half = SHELTER_EXTENT / 2;
  const projection = mat4.ortho(-half, half, -half, half, HEIGHT * 1.6, 0);
  return { position, view, projection, rainDirection: direction };
}
