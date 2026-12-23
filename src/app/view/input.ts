/** 一帧里人想怎么动。各分量 -1 到 1，turn 是弧度。 */
export interface MoveIntent {
  readonly right: number;
  readonly up: number;
  readonly forward: number;
  readonly isFast: boolean;
  /** 往右转、往上看，弧度。 */
  readonly turn: readonly [number, number];
  /** 滚轮要把镜头拉近几倍，1 是没动。 */
  readonly zoomBy: number;
}

const RADIANS_PER_PIXEL = 0.0024;
const ZOOM_PER_PIXEL = 0.001;

/** 键盘和鼠标。拖动画面转视角，滚轮拉近拉远；锁定鼠标后不用按着也能转。 */
export class ViewInput {
  private readonly canvas: HTMLCanvasElement;
  private readonly keys = new Set<string>();
  private turned: [number, number] = [0, 0];
  private scrolled = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('pointerdown', (event) => canvas.setPointerCapture(event.pointerId));
    canvas.addEventListener('pointermove', (event) => {
      if (!this.isLocked && !canvas.hasPointerCapture(event.pointerId)) return;
      this.turned[0] += event.movementX * RADIANS_PER_PIXEL;
      this.turned[1] -= event.movementY * RADIANS_PER_PIXEL;
    });
    canvas.addEventListener('wheel', ({ deltaY }) => (this.scrolled -= deltaY), { passive: true });
    window.addEventListener('keydown', ({ code, ctrlKey, metaKey }) => {
      if (!ctrlKey && !metaKey) this.keys.add(code);
    });
    window.addEventListener('keyup', ({ code }) => this.keys.delete(code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  private get isLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** 走路时锁住鼠标，按 Esc 放开。浏览器可能拒绝（刚放开就再锁），那就还是拖着转。 */
  lockPointer(): void {
    if (!this.isLocked) void Promise.resolve(this.canvas.requestPointerLock()).catch(() => undefined);
  }

  releasePointer(): void {
    if (this.isLocked) document.exitPointerLock();
  }

  /** 取走从上次到现在的输入。 */
  take(): MoveIntent {
    const axis = (positive: string, negative: string): number =>
      Number(this.keys.has(positive)) - Number(this.keys.has(negative));
    const turn = this.turned;
    const zoomBy = Math.exp(this.scrolled * ZOOM_PER_PIXEL);
    this.turned = [0, 0];
    this.scrolled = 0;
    return {
      right: axis('KeyD', 'KeyA'),
      up: axis('KeyE', 'KeyQ'),
      forward: axis('KeyW', 'KeyS'),
      isFast: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      turn,
      zoomBy,
    };
  }
}

export function isIdle({ right, up, forward, turn }: MoveIntent): boolean {
  return right === 0 && up === 0 && forward === 0 && turn[0] === 0 && turn[1] === 0;
}
