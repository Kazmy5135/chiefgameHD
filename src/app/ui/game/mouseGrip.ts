/** 人按 Esc 放开鼠标以后，浏览器要过这么久才肯再锁，毫秒。 */
const RELOCK_MS = 1300;

/** 把鼠标锁在画面里。人按 Esc、切走窗口会丢，丢了就告诉界面去暂停。 */
export class MouseGrip {
  private readonly canvas: HTMLCanvasElement;
  private lostAt = -Infinity;
  private isLettingGo = false;

  constructor(canvas: HTMLCanvasElement, onLost: () => void) {
    this.canvas = canvas;
    document.addEventListener('pointerlockchange', () => {
      if (this.isHeld) return;
      this.lostAt = performance.now();
      if (!this.isLettingGo) onLost();
      this.isLettingGo = false;
    });
  }

  get isHeld(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** 锁上了返回 true。刚按过 Esc 的，等够时间再试一次。 */
  async take(): Promise<boolean> {
    const wait = this.lostAt + RELOCK_MS - performance.now();
    if (wait > 0) await new Promise((resolve) => window.setTimeout(resolve, wait));
    try {
      await this.canvas.requestPointerLock();
    } catch {
      // 浏览器不给锁，由调用的人决定怎么办
      return false;
    }
    return this.isHeld;
  }

  letGo(): void {
    if (!this.isHeld) return;
    this.isLettingGo = true;
    document.exitPointerLock();
  }
}
