import type { CameraState } from '#engine';
import { mat4, vec4, type Mat4 } from 'wgpu-matrix';

/**
 * 平面反射用的相机：放在水面的另一侧，近平面斜切到水面，水下的东西不会画进来。
 * 世界和画面各上下翻一次，所以仍是正常手性，不用改剔除方向；画出来是正着的景物，
 * 采样时用它的 viewProjection 投影就自动对上。
 * margin 是比原画面多看到几成：波纹会把倒影光线带到画面外一点，不留余量边上就漏出天空。
 */
export function mirrorCamera(camera: CameraState, waterLevel: number, margin = 0): CameraState {
  const mirrorWorld = mat4.scale(mat4.translation([0, 2 * waterLevel, 0]), [1, -1, 1]);
  const mirrorScreen = mat4.scaling([1, -1, 1]);
  const view = mat4.multiply(mat4.multiply(mirrorScreen, camera.view), mirrorWorld);
  const position = [camera.position[0], 2 * waterLevel - camera.position[1], camera.position[2]];
  return { position, view, projection: clipBelowWater(widen(camera.projection, margin), view, waterLevel) };
}

function widen(projection: Mat4, margin: number): Mat4 {
  const scale = 1 / (1 + margin);
  return mat4.multiply(mat4.scaling([scale, scale, 1]), projection);
}

/**
 * 反向深度裁剪保留 0 ≤ z ≤ w。把 z 换成 w - scale · dot(plane, p)，z ≤ w 就等价于「在水面以上」；
 * scale 取到画面四角的无穷远处刚好不小于 0，深度精度最好。
 */
function clipBelowWater(projection: Mat4, view: Mat4, waterLevel: number): Mat4 {
  const plane = vec4.transformMat4([0, 1, 0, -waterLevel], mat4.transpose(mat4.inverse(view)));
  const inverse = mat4.inverse(projection);
  const corners = [-1, 1].flatMap((x) => [-1, 1].map((y) => vec4.transformMat4([x, y, 1, 1], inverse)));
  // 每个角的方向归一到 w（即 -z）为 1，再看它离开水面有多快。
  const steepest = Math.max(...corners.map(([x, y, z]) => (plane[0] * x + plane[1] * y + plane[2] * z) / -z));
  const scale = 1 / Math.max(steepest, 1e-3);
  const clipped = mat4.clone(projection);
  for (let column = 0; column < 4; column++) {
    clipped[column * 4 + 2] = projection[column * 4 + 3] - scale * plane[column];
  }
  return clipped;
}
