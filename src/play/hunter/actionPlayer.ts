import type { ActionName, ActionState } from '#game';
import type { ActionTable, ActionTiming } from '../config/hunter.ts';

type RealAction = Exclude<ActionName, 'none'>;

/** 正在做的动作走到第几秒，以及这一刻能不能转身、接招、被打断。 */
export class ActionPlayer implements ActionState {
  name: ActionName = 'none';
  id = 0;
  elapsed = 0;
  private previous = 0;
  private readonly table: ActionTable;

  constructor(table: ActionTable) {
    this.table = table;
  }

  get timing(): ActionTiming | undefined {
    return this.name === 'none' ? undefined : this.table[this.name];
  }

  timingOf(name: RealAction): ActionTiming {
    return this.table[name];
  }

  start(name: RealAction): void {
    this.name = name;
    this.id++;
    this.elapsed = 0;
    this.previous = 0;
  }

  stop(): void {
    this.name = 'none';
    this.elapsed = 0;
    this.previous = 0;
  }

  /** 倒地停在最后一帧，由外面叫起来；循环的一直做；别的做完就停。 */
  update(dt: number): void {
    const { timing } = this;
    if (!timing) return;
    this.previous = this.elapsed;
    this.elapsed += dt;
    if (!timing.loop && this.name !== 'knockdown' && this.elapsed >= timing.duration) this.stop();
  }

  is(...names: ActionName[]): boolean {
    return names.includes(this.name);
  }

  /** 这一步刚走过第 at 秒。 */
  passed(at: number | undefined): boolean {
    return at !== undefined && this.name !== 'none' && this.previous < at && this.elapsed >= at;
  }

  within(window: readonly [number, number] | undefined): boolean {
    return window !== undefined && this.elapsed >= window[0] && this.elapsed <= window[1];
  }

  /** 能接下一招了。 */
  get canChain(): boolean {
    const { timing } = this;
    return !timing || this.elapsed >= (timing.next ?? timing.duration);
  }

  /** 能被翻滚、走动打断了。 */
  get canCancel(): boolean {
    const { timing } = this;
    return !timing || this.elapsed >= (timing.cancel ?? timing.duration);
  }

  /** 腿归自己走：没在做动作，或者只动上半身。 */
  get freesLegs(): boolean {
    const { timing } = this;
    return !timing || timing.upper || this.name === 'charge';
  }

  /** 动作自己带的往前的速度。 */
  get drive(): number {
    const active = this.timing?.move.find(({ from, to }) => this.elapsed >= from && this.elapsed < to);
    return active?.speed ?? 0;
  }
}
