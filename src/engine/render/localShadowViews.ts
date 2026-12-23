import { mat4, vec3 } from 'wgpu-matrix';
import type { SceneLight } from './lights.ts';
import { perspective, type CameraState } from './view.ts';

const NEAR = 0.05;
/** 比 90 度略宽，软阴影采样越过边界时仍有内容。 */
const CUBE_FACE_FOV = (94 * Math.PI) / 180;

/** 点光六个面的朝向和上方向，顺序与 shadows.wgsl 的 cubeFace 一致。 */
const CUBE_FACES = [
  [
    [1, 0, 0],
    [0, 1, 0],
  ],
  [
    [-1, 0, 0],
    [0, 1, 0],
  ],
  [
    [0, 1, 0],
    [0, 0, 1],
  ],
  [
    [0, -1, 0],
    [0, 0, 1],
  ],
  [
    [0, 0, 1],
    [0, 1, 0],
  ],
  [
    [0, 0, -1],
    [0, 1, 0],
  ],
] as const;

/** 按由近到远给要阴影的灯分配层，分完为止。返回每一层的相机，并写回灯的 shadowLayer。 */
export function assignShadowLayers(lights: readonly SceneLight[], maxLayers: number): CameraState[] {
  const views: CameraState[] = [];
  for (const light of lights) {
    if (!light.config.castShadow) continue;
    const cameras = light.config.kind === 'point' ? cubeCameras(light) : [spotCamera(light)];
    if (views.length + cameras.length > maxLayers) continue;
    light.shadowLayer = views.length;
    views.push(...cameras);
  }
  return views;
}

function cubeCameras({ position, config }: SceneLight): CameraState[] {
  return CUBE_FACES.map(([direction, up]) => ({
    position,
    view: mat4.lookAt(position, vec3.add(position, direction), up),
    projection: perspective(CUBE_FACE_FOV, 1, NEAR),
    reach: config.range,
  }));
}

function spotCamera({ position, direction, right, config }: SceneLight): CameraState {
  const angle = config.kind === 'spot' ? config.outerAngle * 2 + 4 : 150;
  return {
    position,
    view: mat4.lookAt(position, vec3.add(position, direction), vec3.cross(direction, right)),
    projection: perspective((Math.min(angle, 150) * Math.PI) / 180, 1, NEAR),
    reach: config.range,
  };
}
