import type { BossState } from '#game';
import type { CutsceneConfig } from '../config/level.ts';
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
  /** 从这里拽它下来时，镜头看哪。 */
  readonly view: CutsceneConfig;
}

/** Boss 打到哪一步：读它自己的状态和标签，加上绕了几圈钢缆。 */
export class BossFight {
  readonly anchors: readonly Anchor[];
  private readonly run: Run;
  private readonly hook: Hook;
  private readonly cable: Cable;
  private stage: Stage = 'legs';
  private wasAsleep = false;
  private wasAwake = false;
  private wasDown = false;
  private turns = 0;
  /** 露出软处露到第几次、拽下来过几次，都从 0 数起。 */
  private exposures = 0;
  private falls = 0;
  private dyingFor = 0;
  private softLeft = 0;
  /** 钢缆正绷着：开始绕了，还没把它拽下来。 */
  private isTaut = false;
  private anchor: Anchor | undefined;

  constructor(run: Run, hook: Hook) {
    this.run = run;
    this.hook = hook;
    this.cable = new Cable(run);
    this.anchors = run.level.boss.anchors.map(({ entity, post, view }) => ({
      position: placeOf(run.world, findNamed(run.world, entity)),
      post,
      view,
    }));
  }

  /** 醒了才给界面看，打死以后过一会儿收掉。 */
  get state(): BossState | undefined {
    const { boss } = this.run.foes;
    const { level } = this.run;
    if (!boss || !this.wasAwake || this.dyingFor > DEATH_SHOWN) return undefined;
    const { left, max } = boss.health;
    return {
      entity: boss.entity,
      health: left,
      healthMax: max,
      limbs: { severed: boss.severedLimbs, needed: level.boss.limbsNeeded },
      stage: this.stage,
      softLeft: this.softLeft,
      softTotal: nth(level.boss.softSeconds, this.exposures),
      dryPatch: boss.dryPatch,
      cable: { turns: this.turns, needed: this.turnsNeeded },
    };
  }

  get current(): Stage | undefined {
    return this.wasAwake ? this.stage : undefined;
  }

  /** 醒着，还没打死。 */
  get isFighting(): boolean {
    return this.wasAwake && this.stage !== 'dying';
  }

  /** 头一次拽下来没打死，已经爬回去挂好了。 */
  get hasClimbedBack(): boolean {
    const isBusy = this.run.foes.boss?.tags.includes('busy') === true;
    return this.falls === 1 && this.stage === 'drag' && !isBusy;
  }

  canWind(): boolean {
    return this.hook.latched?.isBoss === true && this.stage === 'drag' && this.turns < this.turnsNeeded;
  }

  /** 正在绕：钢缆绷住它，它就不出招。 */
  tighten(): void {
    this.isTaut = true;
  }

  /** 绕上一圈；绕够了就把它拽下来。 */
  wind(anchor: Anchor): void {
    const { emit } = this.run;
    const { position, post } = anchor;
    this.turns++;
    emit({ type: 'cable', turn: this.turns, turns: this.turnsNeeded, position });
    this.cable.addLoop(post);
    if (this.turns < this.turnsNeeded) return;
    this.anchor = anchor;
    emit({ type: 'taut', position });
    emit({ type: 'boss', phase: 'dragged' });
    this.hook.stretch(DRAG_SECONDS);
  }

  /** 正被拽下来，或者刚打死：这几秒镜头该从哪看它。人贴着它，平时的镜头看不见。 */
  get spectacle(): CutsceneConfig | undefined {
    const isFalling = this.stage === 'drag' && this.run.foes.boss?.tags.includes('dragged') === true;
    return isFalling || (this.stage === 'dying' && this.dyingFor < DEATH_SECONDS)
      ? this.anchor?.view
      : undefined;
  }

  /** healthShare 是人还剩几成血，downs 是人这一局倒过几次。 */
  update(healthShare: number, downs: number, dt: number): void {
    const { boss } = this.run.foes;
    if (!boss) return;
    this.wake(boss);
    const { mercyBelow, mercyAfterDowns } = this.run.level.boss.ease;
    if (this.wasAwake && (healthShare < mercyBelow || downs >= mercyAfterDowns)) boss.signal('mercy');
    if (this.isTaut) this.haul(boss);
    if (this.stage === 'dying') this.dyingFor += dt;
    const stage = this.read(boss);
    this.softLeft = stage === 'soft' ? Math.max(0, this.softLeft - dt) : 0;
    const isSpared = boss.spare(nth(this.run.level.boss.spares, Math.max(0, this.falls - 1)));
    if (stage !== this.stage) this.enter(stage);
    else if (stage === 'soft' && (this.softLeft === 0 || isSpared)) boss.signal('recover');
  }

  private enter(stage: Stage): void {
    const { emit, level } = this.run;
    const from = this.stage;
    this.stage = stage;
    if (from === 'soft') this.exposures++;
    if (stage === 'drag') {
      this.unwind();
      emit({ type: 'boss', phase: from === 'legs' ? 'loosened' : 'retreated' });
    } else if (stage === 'hard') {
      this.falls++;
      emit({ type: 'boss', phase: 'down' });
    } else if (stage === 'soft') {
      this.softLeft = nth(level.boss.softSeconds, this.exposures);
      emit({ type: 'boss', phase: 'exposed' });
    } else if (stage === 'dying') emit({ type: 'boss', phase: 'dead' });
  }

  private get turnsNeeded(): number {
    return nth(this.run.level.boss.turns, this.falls);
  }

  /** 刚放进场、一步还没走的时候什么标签都没有，见它睡着过才算得上醒。 */
  private wake(boss: Foe): void {
    if (this.wasAwake) return;
    if (boss.tags.includes('asleep')) this.wasAsleep = true;
    else if (this.wasAsleep) {
      this.wasAwake = true;
      this.run.emit({ type: 'boss', phase: 'woken' });
    }
  }

  /** 它正忙着（断腕、换手）时听不见，所以每步都说一遍，直到它照做。 */
  private haul(boss: Foe): void {
    if (boss.isDead || boss.tags.includes('dragged')) this.isTaut = false;
    else if (!this.hook.latched) {
      this.isTaut = false;
      this.unwind();
      boss.signal('untether');
    } else if (this.turns >= this.turnsNeeded) boss.signal('dragged');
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

/** 第几次用第几个，超过就一直用最后一个。 */
function nth(values: readonly number[], index: number): number {
  return values[Math.min(index, values.length - 1)];
}

/** 打死以后血条再留几秒。 */
const DEATH_SHOWN = 8;
/** 打死以后看着它瘫下去，秒。 */
const DEATH_SECONDS = 4;
/** 从绕满到摔下来，钢缆一直绷着，秒。 */
const DRAG_SECONDS = 6.5;
