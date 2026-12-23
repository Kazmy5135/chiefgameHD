import type { Position } from '#game';
import { type Condition, isInZone, type LevelConfig } from '../config/level.ts';
import type { Hook } from '../combat/hook.ts';
import type { Wounds } from '../hunter/wounds.ts';
import { planar } from '../math.ts';
import type { Run } from '../run.ts';
import type { Sky } from '../scene/sky.ts';
import type { Anchor, BossFight } from './bossFight.ts';
import type { Cargo } from './cargo.ts';
import type { Interactions } from './interactions.ts';
import { Nudge } from './nudge.ts';

type Objective = LevelConfig['objectives'][number];

export interface DirectorParts {
  readonly boss: BossFight;
  readonly hook: Hook;
  readonly cargo: Cargo;
  readonly wounds: Wounds;
  readonly sky: Sky;
  readonly interactions: Interactions;
}

/** 指着的铁座，要另一个近出这么多米才换，免得人站在中间时箭头来回跳。 */
const ANCHOR_SWITCH = 2;

/** 走到第几段、该干什么、说什么话、倒地回哪。全照关卡配置里的条件，不认识具体的地图。 */
export class Director {
  timeLeft: number;
  elapsed = 0;
  deaths = 0;
  checkpoint: LevelConfig['checkpoints'][number];
  private readonly run: Run;
  private readonly parts: DirectorParts;
  private readonly visited = new Set<string>();
  private readonly said = new Set<number>();
  private hasHastened = false;
  private objective: Objective;
  private anchor: Anchor;
  private readonly nudge: Nudge;

  constructor(run: Run, parts: DirectorParts) {
    this.run = run;
    this.parts = parts;
    this.timeLeft = run.level.collapse.seconds;
    [this.checkpoint] = run.level.checkpoints;
    this.objective = run.level.objectives[run.level.objectives.length - 1];
    [this.anchor] = parts.boss.anchors;
    this.nudge = new Nudge(run.level.nudge);
  }

  get stage(): string {
    return this.objective.stage;
  }

  get current(): string {
    return this.objective.objective;
  }

  get waypoint(): Position | undefined {
    const { waypoint, when } = this.objective;
    if (waypoint) return waypoint === 'anchor' ? this.anchor.position : waypoint;
    // 肉掉在哪，就指哪
    const item = this.parts.cargo.dropped.find(({ meat }) => meat.kind === when.dropped);
    return item?.position ?? (this.objective.when.boss ? this.run.foes.boss?.position : undefined);
  }

  update(dt: number): void {
    const { level, body, emit } = this.run;
    this.elapsed += dt;
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    const [x, , z] = body.position;
    for (const [name, zone] of Object.entries(level.zones)) if (isInZone(zone, x, z)) this.visited.add(name);
    this.remember();
    this.pickAnchor();
    const objective = level.objectives.find(({ when }) => this.holds(when));
    if (!objective) throw new Error('关卡配置的 objectives 最后一条要什么条件都不写，兜底用');
    if (objective.stage !== this.objective.stage)
      emit({ type: 'stage', from: this.objective.stage, to: objective.stage });
    this.objective = objective;
    level.cues.forEach(({ line, tip, when }, i) => {
      if (this.said.has(i) || !this.holds(when)) return;
      this.said.add(i);
      if (line !== undefined) emit({ type: 'line', id: line });
      if (tip !== undefined) emit({ type: 'tip', id: tip });
    });
    this.remind(dt);
    this.hasten();
  }

  /** Boss 头一次爬回去，要等雨才打得动：把下一场雨提前。正下着就等停了再算。 */
  private hasten(): void {
    const { boss, sky } = this.parts;
    if (this.hasHastened || !boss.hasClimbedBack || sky.isRaining) return;
    this.hasHastened = true;
    const { seconds, pace } = this.run.level.boss.nextRain;
    sky.hasten(seconds, pace);
  }

  /** 卡住了就把该干什么说得更直白。 */
  private remind(dt: number): void {
    const { boss, cargo, sky, wounds } = this.parts;
    const { limbs, cable, health = 0 } = boss.state ?? {};
    const situation = {
      objective: this.current,
      // 打掉几百血算一步，磨一下不算
      progress: [limbs?.severed, cable?.turns, Math.ceil(health / 300), cargo.packed.length].join('/'),
      position: this.run.body.position,
      waypoint: this.waypoint,
      isWaiting: wounds.isDown || (sky.isRaining && wounds.isSheltered && !boss.isFighting),
    };
    const { nudge } = this.objective;
    if (this.nudge.update(situation, dt) && nudge !== undefined) this.run.emit({ type: 'line', id: nudge });
  }

  /** 倒一次：扣时间，记一笔。打着 Boss 倒的，回到它跟前的屋檐，不用从头跑过来。 */
  countDeath(): void {
    const { collapse, checkpoints, boss } = this.run.level;
    this.deaths++;
    this.timeLeft = Math.max(0, this.timeLeft - collapse.perDeath);
    if (!this.parts.boss.isFighting) return;
    const near = checkpoints.find(({ id }) => id === boss.ease.checkpoint);
    if (!near) throw new Error(`关卡配置的 checkpoints 里没有 ${boss.ease.checkpoint}`);
    this.checkpoint = near;
  }

  private remember(): void {
    const { level, body, emit } = this.run;
    const reached = level.checkpoints.find(
      ({ position, radius }) => planar(position, body.position) < radius && body.isGrounded,
    );
    if (!reached || reached === this.checkpoint) return;
    this.checkpoint = reached;
    emit({ type: 'checkpoint', name: reached.id, position: reached.position });
  }

  private pickAnchor(): void {
    const far = ({ position }: Anchor): number => planar(position, this.run.body.position);
    for (const anchor of this.parts.boss.anchors)
      if (far(anchor) < far(this.anchor) - ANCHOR_SWITCH) this.anchor = anchor;
  }

  private holds(when: Condition): boolean {
    return this.holdsForPlace(when) && this.holdsForThings(when) && this.holdsForBoss(when);
  }

  private holdsForPlace({
    inside,
    visited,
    sky,
    isSheltered,
    timeLeftBelow,
    elapsedAbove,
  }: Condition): boolean {
    const { level, body } = this.run;
    const { parts } = this;
    return (
      (inside === undefined || isInZone(level.zones[inside], body.position[0], body.position[2])) &&
      (visited === undefined || this.visited.has(visited)) &&
      (sky === undefined || sky.includes(parts.sky.stage)) &&
      (isSheltered === undefined || parts.wounds.isSheltered === isSheltered) &&
      (timeLeftBelow === undefined || this.timeLeft < timeLeftBelow) &&
      (elapsedAbove === undefined || this.elapsed > elapsedAbove)
    );
  }

  private isNear({ creature, distance }: NonNullable<Condition['near']>): boolean {
    const { foes, body } = this.run;
    return foes.all.some(
      ({ kind, position }) => kind === creature && planar(position, body.position) < distance,
    );
  }

  private holdsForBoss({ boss, hooked, climbedBack }: Condition): boolean {
    const { current } = this.parts.boss;
    return (
      (boss === undefined || (current !== undefined && boss.includes(current))) &&
      (hooked === undefined || (this.parts.hook.latched?.isBoss === true) === hooked) &&
      (climbedBack === undefined || this.parts.boss.hasClimbedBack === climbedBack)
    );
  }

  private holdsForThings({ carrying, dropped, wasLifted, near, canCarve }: Condition): boolean {
    const { parts } = this;
    const { cargo } = parts;
    return (
      (carrying === undefined || cargo.carried?.kind === carrying) &&
      (dropped === undefined ||
        cargo.dropped.some(
          ({ meat }) => meat.kind === dropped && (wasLifted === undefined || meat.wasLifted === wasLifted),
        )) &&
      (near === undefined || this.isNear(near)) &&
      (canCarve === undefined || parts.interactions.canCarve() === canCarve)
    );
  }
}
