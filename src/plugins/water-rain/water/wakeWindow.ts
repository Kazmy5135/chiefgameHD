/** 推水模拟跟着相机走的那块方形窗口。格子固定在世界上，纹理首尾相接地重用，相机移动时不用搬数据。 */
export interface WakeWindow {
  /** 窗口最小角的格子编号。 */
  readonly origin: readonly [x: number, z: number];
}

/** 窗口中心放在相机前方，画面里看得到的水面尽量落在里面。 */
export function placeWakeWindow(
  eye: ArrayLike<number>,
  forward: readonly [x: number, z: number],
  size: number,
  cell: number,
): WakeWindow {
  const ahead = size * cell * 0.3;
  const corner = (position: number, direction: number): number =>
    Math.floor((position + direction * ahead) / cell) - size / 2;
  return { origin: [corner(eye[0], forward[0]), corner(eye[2], forward[1])] };
}

/** 九点拉普拉斯配半隐式欧拉的稳定上限是 0.866，留出余量。 */
const COURANT = 0.6;
const MAX_STEPS = 4;

/** 把一帧拆成几个稳定的小步。卡顿时宁可少走一点，也不让波炸开。 */
export function wakeSteps(dt: number, speed: number, cell: number): { count: number; dt: number } {
  const longest = (COURANT * cell) / speed;
  const count = Math.min(MAX_STEPS, Math.max(1, Math.ceil(dt / longest - 1e-6)));
  return { count, dt: Math.min(dt / count, longest) };
}
