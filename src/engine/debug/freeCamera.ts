import { vec3 } from 'wgpu-matrix';
import type { CameraPose, Engine } from '../engine.ts';

const SPEED = 4;
const FAST_FACTOR = 5;
const RADIANS_PER_PIXEL = 0.0025;
const MAX_PITCH = 1.55;

/** 右键拖动转向，WASD 移动，QE 升降，Shift 加速。按下任意移动键即接管当前机位。 */
export class FreeCamera {
  private readonly engine: Engine;
  private readonly keys = new Set<string>();

  constructor(engine: Engine, canvas: HTMLCanvasElement) {
    this.engine = engine;
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button === 2) canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (canvas.hasPointerCapture(event.pointerId)) this.turn(event.movementX, event.movementY);
    });
    window.addEventListener('keydown', ({ code }) => this.keys.add(code));
    window.addEventListener('keyup', ({ code }) => this.keys.delete(code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  update(elapsed: number): void {
    const axis = (positive: string, negative: string): number =>
      Number(this.keys.has(positive)) - Number(this.keys.has(negative));
    const [right, up, forward] = [axis('KeyD', 'KeyA'), axis('KeyE', 'KeyQ'), axis('KeyW', 'KeyS')];
    if (right === 0 && up === 0 && forward === 0) return;
    const { position, target } = this.engine.camera;
    const direction = vec3.normalize(vec3.subtract(target, position));
    const side = vec3.normalize(vec3.cross(direction, [0, 1, 0]));
    const move = vec3.add(vec3.mulScalar(direction, forward), vec3.mulScalar(side, right));
    move[1] += up;
    const distance = SPEED * elapsed * (this.keys.has('ShiftLeft') ? FAST_FACTOR : 1);
    const offset = vec3.mulScalar(move, distance);
    this.place(vec3.add(position, offset), direction);
  }

  private turn(dx: number, dy: number): void {
    const { position, target } = this.engine.camera;
    const [x, y, z] = vec3.normalize(vec3.subtract(target, position));
    const yaw = Math.atan2(x, -z) + dx * RADIANS_PER_PIXEL;
    const pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.asin(y) - dy * RADIANS_PER_PIXEL));
    const level = Math.cos(pitch);
    this.place(position, [Math.sin(yaw) * level, Math.sin(pitch), -Math.cos(yaw) * level]);
  }

  private place(position: ArrayLike<number>, direction: ArrayLike<number>): void {
    const at = [position[0], position[1], position[2]] as const;
    const target = [at[0] + direction[0], at[1] + direction[1], at[2] + direction[2]] as const;
    const camera: CameraPose = { ...this.engine.camera, position: at, target };
    this.engine.camera = camera;
  }
}
