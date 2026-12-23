import type { BossState } from '#game';
import type { Vec3 } from '../math.ts';
import type { Run } from '../run.ts';
import type { Foe } from '../scene/creatures.ts';
import type { Hook } from '../combat/hook.ts';
import { findNamed, placeOf } from '../scene/named.ts';
import { Cable } from './cable.ts';

type Stage = BossState['stage'];

/** 能绕钢缆的一处；post 是钢缆绕在哪个实体上。 */
export interface Anchor {
  readonly position: Vec3;
  readonly post: string;
}

/** Boss 打到哪一步：读它自己的状态和标签，加上绕了几圈钢缆。 */
export class BossFight {
  readonly anchors: readonly Anchor[];
  private readonly run: Run;
  private readonly hook: Hook;
  private readonly cable: Cable;
  private stage: Stage = 'legs';
  private wasAwake = false;
  private wasDown = false;
  private turns = 0;
  private softLeft = 0;
  /** 钢缆正绷着：开始绕了，还没把它拽下来。 */
  private isTaut = false;

  constructor(run: Run, hook: Hook) {
    this.run = run;
    this.hook = hook;
    this.cable = new Cable(run);
    this.anchors = run.level.boss.anchors.map(({ entity, post }) => ({
      position: placeOf(run.world, findNamed(run.world, entity)),
      post,
    }));
  }

  /** 醒了才给界面看。 */
  get state(): BossState | undefined {
    const { boss } = this.run.foes;
    const { level } = this.run;
    if (!boss || !this.wasAwake) return undefined;
    const { left, max } = boss.health;
    return {
      entity: boss.entity,
      health: left,
      healthMax: max,
      limbs: { severed: boss.severedLimbs, needed: level.boss.limbsNeeded },
      stage: this.stage,
      softLeft: this.softLeft,
      softTotal: level.boss.softSeconds,
      dryPatch: boss.dryPatch,
      cable: { turns: this.turns, needed: level.boss.turns },
    };
  }

  get current(): Stage | undefined {
    return this.wasAwake ? this.stage : undefined;
  }

  canWind(): boolean {
    return (
      this.hook.latched?.isBoss === true && this.stage === 'drag' && this.turns < this.run.level.boss.turns
    );
  }

  /** 正在绕：钢缆绷住它，它就不出招。 */
  tighten(): void {
    this.isTaut = true;
  }

  /** 绕上一圈；绕够了就把它拽下来。 */
  wind({ position, post }: Anchor): void {
    const { level, emit } = this.run;
    this.turns++;
    emit({ type: 'cable', turn: this.turns, turns: level.boss.turns, position });
    this.cable.addLoop(post);
    if (this.turns < level.boss.turns) return;
    emit({ type: 'taut', position });
    emit({ type: 'boss', phase: 'dragged' });
    this.hook.stretch(DRAG_SECONDS);
  }

  update(dt: number): void {
    const { boss } = this.run.foes;
    if (!boss) return;
    const { emit } = this.run;
    if (!this.wasAwake && !boss.tags.includes('asleep')) {
      this.wasAwake = true;
      emit({ type: 'boss', phase: 'woken' });
    }
    if (this.isTaut) this.haul(boss);
    const stage = this.read(boss);
    this.softLeft = stage === 'soft' ? Math.max(0, this.softLeft - dt) : 0;
    if (stage === this.stage) return;
    const from = this.stage;
    this.stage = stage;
    if (stage === 'drag') {
      this.unwind();
      emit({ type: 'boss', phase: from === 'legs' ? 'loosened' : 'retreated' });
    } else if (stage === 'hard') emit({ type: 'boss', phase: 'down' });
    else if (stage === 'soft') {
      this.softLeft = this.run.level.boss.softSeconds;
      emit({ type: 'boss', phase: 'exposed' });
    } else if (stage === 'dying') emit({ type: 'boss', phase: 'dead' });
  }

  /** 它正忙着（断腕、换手）时听不见，所以每步都说一遍，直到它照做。 */
  private haul(boss: Foe): void {
    if (boss.isDead || boss.tags.includes('dragged')) this.isTaut = false;
    else if (!this.hook.latched) {
      this.isTaut = false;
      this.unwind();
      boss.signal('untether');
    } else if (this.turns >= this.run.level.boss.turns) boss.signal('dragged');
    else if (!boss.tags.includes('tethered')) boss.signal('tether');
  }

  private unwind(): void {
    this.turns = 0;
    this.cable.clear();
  }

  private read(boss: Foe): Stage {
    if (boss.isDead) return 'dying';
    if (boss.tags.includes('exposed')) return 'soft';
    // 拽着的时候还吊在拱里，落了地才算摔下来
    if (boss.tags.includes('dragged') && !boss.tags.includes('busy')) this.wasDown = true;
    else if (!boss.tags.includes('dragged')) this.wasDown = false;
    if (this.wasDown) return 'hard';
    return boss.severedLimbs >= this.run.level.boss.limbsNeeded ? 'drag' : 'legs';
  }
}

/** 从绕满到摔下来，钢缆一直绷着，秒。 */
const DRAG_SECONDS = 6.5;
