import type { Entity } from '#engine';
import type { HookState } from '#game';
import {
  add,
  directionOf,
  distance,
  headingOf,
  normalize,
  type ReadonlyVec3,
  scale,
  sub,
  type Vec3,
  yawTo,
} from '../math.ts';
import type { Run } from '../run.ts';
import type { Foe } from '../scene/creatures.ts';
import { type Aimed, aimedAt, chestOf } from './aim.ts';

/** 收回来比甩出去快几倍。 */
const RETURN_FACTOR = 1.6;
/** 拽轻的最多拽这么久，卡住了就算了，秒。 */
const PULL_LIMIT = 1.4;

/** 甩钩：飞出去、钩住、拽过来，或者连着大家伙。 */
export class Hook implements HookState {
  phase: HookState['phase'] = 'idle';
  readonly tip: Vec3 = [0, 0, 0];
  cooldown = 0;
  /** 准星对着的、钩得到的。 */
  aimed: Aimed | undefined;
  private readonly run: Run;
  /** 甩出去的那一刻认准的，或者没认准时飞去的地方。 */
  private goal: Aimed | Vec3 = [0, 0, 0];
  private foe: Foe | undefined;
  private part = '';
  private heldFor = 0;
  /** 拽大家伙时还绷几秒；没在拽是 undefined。 */
  private strained: number | undefined;

  constructor(run: Run) {
    this.run = run;
  }

  get cooldownTotal(): number {
    return this.run.hunter.hook.cooldown;
  }

  get canReach(): boolean {
    return this.aimed !== undefined;
  }

  get target(): Entity | undefined {
    return this.foe?.entity;
  }

  /** 钩着的那只；没钩着就没有。 */
  get latched(): Foe | undefined {
    return this.phase === 'latched' ? this.foe : undefined;
  }

  tryThrow(): boolean {
    const { run } = this;
    if (!run.controls.has('hook') || this.phase !== 'idle' || this.cooldown > 0 || !run.action.canCancel)
      return false;
    run.controls.take('hook');
    run.action.start('hook_throw');
    run.facing = this.aimed ? yawTo(run.body.position, this.aimed.sphere.position) : run.controls.intent.yaw;
    run.emit({ type: 'action', name: 'hook_throw', position: [...run.body.position] });
    return true;
  }

  update(dt: number, eye: ReadonlyVec3): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.aimed = aimedAt(this.run, eye);
    const { action } = this.run;
    if (action.is('hook_throw') && action.passed(action.timing?.release)) this.release(eye);
    if (this.phase === 'flying') this.fly(dt);
    else if (this.phase === 'latched') this.hold(dt);
    else if (this.phase === 'returning') this.comeBack(dt);
    else set(this.tip, this.hand);
  }

  /** 松开，钩子收回来。 */
  letGo(): void {
    if (this.phase === 'idle') return;
    this.phase = 'returning';
    this.foe = undefined;
    this.strained = undefined;
  }

  /** 正拽着大家伙：再绷 seconds 秒，之后自己松开。 */
  stretch(seconds: number): void {
    this.strained = seconds;
  }

  private get hand(): Vec3 {
    return add(chestOf(this.run), scale(headingOf(this.run.facing), 0.4));
  }

  private release(eye: ReadonlyVec3): void {
    const { run } = this;
    const { yaw, pitch } = run.controls.intent;
    const { range } = run.hunter.hook;
    this.goal = this.aimed ?? add(eye, scale(directionOf(yaw, pitch), range + distance(eye, chestOf(run))));
    this.phase = 'flying';
    this.cooldown = this.cooldownTotal;
    set(this.tip, this.hand);
    run.emit({ type: 'hook', step: 'thrown', position: [...this.tip], target: undefined });
  }

  private fly(dt: number): void {
    const { speed } = this.run.hunter.hook;
    const target = Array.isArray(this.goal)
      ? this.goal
      : (this.goal.foe.sphereOf(this.goal.sphere.part, this.goal.sphere.position)?.position ??
        this.goal.sphere.position);
    if (!this.moveTip(target, speed * dt)) return;
    if (Array.isArray(this.goal)) {
      this.run.emit({ type: 'hook', step: 'missed', position: [...this.tip], target: undefined });
      this.phase = 'returning';
    } else this.latch(this.goal);
  }

  private latch({ foe, sphere }: Aimed): void {
    const { run } = this;
    const { damage, impact } = run.hunter.hook;
    const from = chestOf(run);
    const outcome = foe.strike({ from, sphere, damage, impact, kind: 'hook' });
    const direction = normalize(sub(sphere.position, from));
    this.phase = 'latched';
    this.foe = foe;
    this.part = sphere.part;
    this.heldFor = 0;
    run.emit({ type: 'hook', step: 'latched', position: [...this.tip], target: foe.entity });
    run.emit({
      type: 'hit',
      weapon: 'hook',
      target: foe.entity,
      creature: foe.kind,
      part: outcome.part,
      position: [...this.tip],
      direction,
      damage: outcome.damage,
      surface: outcome.plated ? 'shell' : 'flesh',
      power: 0,
      limb: outcome.limb === 'whole' ? undefined : outcome.limb,
      isWeakSpot: false,
      isKill: outcome.killed,
      hitStop: 0.03,
    });
    run.jolt(0.03, 0.15);
    if (!run.action.is('roll')) run.action.start('hook_pull');
  }

  private hold(dt: number): void {
    const foe = this.foe!;
    const { run } = this;
    const { range, cable, holdSeconds, pullTo, pullSpeed } = run.hunter.hook;
    this.heldFor += dt;
    if (this.strained !== undefined) this.strained -= dt;
    const sphere = foe.sphereOf(this.part, this.tip);
    if (sphere) set(this.tip, sphere.position);
    const chest = chestOf(run);
    const isPulled = foe.config.hook === 'pull';
    const length = distance(this.tip, chest);
    const limit = isPulled ? PULL_LIMIT : foe.isBoss ? Infinity : holdSeconds;
    if (
      (this.strained ?? 1) <= 0 ||
      this.heldFor > limit ||
      length > (foe.isBoss ? cable : range * 1.4) ||
      (foe.isDead && !isPulled)
    ) {
      this.letGo();
      return;
    }
    if (!isPulled) return;
    const toward = normalize(sub(foe.position, run.body.position));
    foe.dragTo(add(run.body.position, scale([toward[0], 0, toward[2]], pullTo)), pullSpeed * dt);
    if (
      Math.hypot(foe.position[0] - run.body.position[0], foe.position[2] - run.body.position[2]) <
      pullTo + 0.15
    )
      this.letGo();
  }

  private comeBack(dt: number): void {
    if (!this.moveTip(this.hand, this.run.hunter.hook.speed * RETURN_FACTOR * dt)) return;
    this.phase = 'idle';
    this.run.emit({ type: 'hook', step: 'returned', position: [...this.tip], target: undefined });
  }

  /** 钩尖往 goal 挪 step，到了返回 true。 */
  private moveTip(goal: ReadonlyVec3, step: number): boolean {
    const gap = distance(this.tip, goal);
    set(this.tip, gap <= step ? goal : add(this.tip, scale(sub(goal, this.tip), step / gap)));
    return gap <= step;
  }
}

function set(target: Vec3, value: ReadonlyVec3): void {
  [target[0], target[1], target[2]] = value;
}
