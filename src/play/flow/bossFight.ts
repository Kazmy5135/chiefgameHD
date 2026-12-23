import type { BossState } from '#game';
import type { ReadonlyVec3 } from '../math.ts';
import type { Run } from '../run.ts';
import type { Foe } from '../scene/creatures.ts';
import type { Hook } from '../combat/hook.ts';

type Stage = BossState['stage'];

/** Boss 打到哪一步：读它自己的状态和标签，加上绕了几圈钢缆。 */
export class BossFight {
  private readonly run: Run;
  private stage: Stage = 'legs';
  private wasAwake = false;
  private wasDown = false;
  private turns = 0;
  private softLeft = 0;

  constructor(run: Run) {
    this.run = run;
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

  canWind(latched: Foe | undefined): boolean {
    return latched?.isBoss === true && this.stage === 'drag' && this.turns < this.run.level.boss.turns;
  }

  /** 绕上一圈；绕够了就把它拽下来。 */
  wind(anchor: ReadonlyVec3, hook: Hook): void {
    const { level, emit, foes } = this.run;
    this.turns++;
    emit({ type: 'cable', turn: this.turns, turns: level.boss.turns, position: [...anchor] });
    if (this.turns < level.boss.turns) return;
    foes.boss!.signal('dragged');
    emit({ type: 'boss', phase: 'dragged' });
    hook.stretch(DRAG_SECONDS);
  }

  update(dt: number): void {
    const { boss } = this.run.foes;
    if (!boss) return;
    const { emit } = this.run;
    if (!this.wasAwake && !boss.tags.includes('asleep')) {
      this.wasAwake = true;
      emit({ type: 'boss', phase: 'woken' });
    }
    const stage = this.read(boss);
    this.softLeft = stage === 'soft' ? Math.max(0, this.softLeft - dt) : 0;
    if (stage === this.stage) return;
    const from = this.stage;
    this.stage = stage;
    if (stage === 'drag') {
      this.turns = 0;
      emit({ type: 'boss', phase: from === 'legs' ? 'loosened' : 'retreated' });
    } else if (stage === 'hard') emit({ type: 'boss', phase: 'down' });
    else if (stage === 'soft') {
      this.softLeft = this.run.level.boss.softSeconds;
      emit({ type: 'boss', phase: 'exposed' });
    } else if (stage === 'dying') emit({ type: 'boss', phase: 'dead' });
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
