import type { Controls } from '../play/index.ts';

const RADIANS_PER_PIXEL = 0.0023;
/** 往下、往上最多看多少，弧度。 */
const PITCH_RANGE = [-1.05, 0.75] as const;
/** 浏览器偶尔会报一下跳几百像素的假移动，丢掉。 */
const GLITCH = 400;

/**
 * 键盘鼠标 → 人想做什么。锁鼠标、Esc 归界面：没锁着就不转镜头、不认按键。
 * 灵敏度每次现取，改了当场生效。
 */
export class GameInput {
  private readonly controls: Controls;
  private readonly canvas: HTMLCanvasElement;
  private readonly sensitivity: () => number;
  private readonly keys = new Set<string>();

  constructor(canvas: HTMLCanvasElement, controls: Controls, sensitivity: () => number) {
    this.canvas = canvas;
    this.controls = controls;
    this.sensitivity = sensitivity;
    window.addEventListener('keydown', (event) => this.keyDown(event));
    window.addEventListener('keyup', ({ code }) => this.keys.delete(code));
    window.addEventListener('blur', () => this.release());
    window.addEventListener('contextmenu', (event) => event.preventDefault());
    document.addEventListener('pointerlockchange', () => this.release());
    document.addEventListener('mousemove', (event) => this.turn(event));
    document.addEventListener('mousedown', ({ button }) => this.mouseDown(button));
    document.addEventListener('mouseup', ({ button }) => {
      if (button === 0) controls.intent.isAttackHeld = false;
    });
  }

  private get isActive(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** 每帧推进之前：方向键按住多久就走多久。 */
  update(): void {
    const { intent } = this.controls;
    const axis = (positive: string, negative: string): number =>
      this.isActive ? Number(this.keys.has(positive)) - Number(this.keys.has(negative)) : 0;
    intent.right = axis('KeyD', 'KeyA');
    intent.forward = axis('KeyW', 'KeyS');
    intent.isRunning = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    intent.isUseHeld = this.isActive && this.keys.has('KeyE');
  }

  private release(): void {
    this.keys.clear();
    this.controls.intent.isAttackHeld = false;
  }

  private keyDown({ code, repeat }: KeyboardEvent): void {
    if (!this.isActive || repeat) return;
    this.keys.add(code);
    if (code === 'Space') this.controls.press('roll');
    if (code === 'KeyE') this.controls.press('use');
  }

  private mouseDown(button: number): void {
    if (!this.isActive) return;
    if (button === 0) {
      this.controls.press('attack');
      this.controls.intent.isAttackHeld = true;
    }
    if (button === 2) this.controls.press('hook');
  }

  private turn({ movementX, movementY }: MouseEvent): void {
    if (!this.isActive || Math.abs(movementX) > GLITCH || Math.abs(movementY) > GLITCH) return;
    const { intent } = this.controls;
    const rate = RADIANS_PER_PIXEL * this.sensitivity();
    intent.yaw -= movementX * rate;
    const [low, high] = PITCH_RANGE;
    intent.pitch = Math.max(low, Math.min(high, intent.pitch - movementY * rate));
  }
}
