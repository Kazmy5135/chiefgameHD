/** 人想做什么。键盘、自动试玩、测试都给同一份；方向相对镜头。 */
export interface HunterIntent {
  /** 往右、往前，各 -1 到 1。 */
  right: number;
  forward: number;
  isRunning: boolean;
  /** 镜头朝哪，弧度；0 朝 +Z，往左转为正。pitch 往上为正。 */
  yaw: number;
  pitch: number;
  /** 正按着左键、E。 */
  isAttackHeld: boolean;
  isUseHeld: boolean;
}

/** 往下、往上最多看多少，弧度。再往上抬，人就掉出画面底下了。 */
export const PITCH_RANGE = [-1.05, 0.75] as const;

export type Press = 'attack' | 'hook' | 'roll' | 'use';

/** 早按这么久也算数，秒：上一招没完就按下一招，不会丢。 */
const BUFFER = 0.3;

/** 按下的那一下先记着，等能做的那一步取走；一帧里有几个固定步也只算一次。 */
export class Controls {
  readonly intent: HunterIntent = {
    right: 0,
    forward: 0,
    isRunning: false,
    yaw: 0,
    pitch: 0,
    isAttackHeld: false,
    isUseHeld: false,
  };
  private readonly pressed = new Map<Press, number>();

  press(name: Press): void {
    this.pressed.set(name, BUFFER);
  }

  /** 有没有刚按过；取走就没了。 */
  take(name: Press): boolean {
    return this.pressed.delete(name);
  }

  has(name: Press): boolean {
    return this.pressed.has(name);
  }

  forget(): void {
    this.pressed.clear();
    Object.assign(this.intent, {
      right: 0,
      forward: 0,
      isRunning: false,
      isAttackHeld: false,
      isUseHeld: false,
    });
  }

  update(dt: number): void {
    for (const [name, left] of this.pressed) {
      if (left <= dt) this.pressed.delete(name);
      else this.pressed.set(name, left - dt);
    }
  }
}
