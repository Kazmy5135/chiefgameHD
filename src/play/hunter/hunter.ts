import { Transform } from '#engine';
import type { Gait, HunterState, Position } from '#game';
import { quat } from 'wgpu-matrix';
import { Hunter as PreyMark } from '../../plugins/creatures/index.ts';
import type { Hammer } from '../combat/hammer.ts';
import type { Hook } from '../combat/hook.ts';
import type { Cargo } from '../flow/cargo.ts';
import type { Interactions } from '../flow/interactions.ts';
import { dot, follow, headingOf, planar, rightOf, turnBetween, yawTo } from '../math.ts';
import type { Run } from '../run.ts';
import type { Wounds } from './wounds.ts';

export interface HunterParts {
  readonly hammer: Hammer;
  readonly hook: Hook;
  readonly wounds: Wounds;
  readonly cargo: Cargo;
  readonly interactions: Interactions;
}

/** 走一步、跑一步跨多远，米。 */
const STRIDE = { walk: 0.78, run: 1.15 };
/** 抡锤起手的前几成还能翻滚躲开，之后就收不住了。 */
const REGRET = 0.55;
/** 盯着多近的怪看，米。 */
const NOTICE = 9;

/** 人这一步做什么：听输入，走动，开始和打断动作。 */
export class HunterControl implements HunterState {
  readonly aim = { yaw: 0, pitch: 0 };
  fatigue = 0;
  private readonly run: Run;
  private readonly parts: HunterParts;
  private walked = 0;

  constructor(run: Run, parts: HunterParts) {
    this.run = run;
    this.parts = parts;
  }

  get entity(): number {
    return this.run.entity;
  }
  get position(): Position {
    return this.run.body.position;
  }
  get velocity(): Position {
    return this.run.body.velocity;
  }
  get facing(): number {
    return this.run.facing;
  }
  get health(): number {
    return this.parts.wounds.health;
  }
  get healthMax(): number {
    return this.run.hunter.health;
  }
  get action(): HunterState['action'] {
    return this.run.action;
  }
  get work(): HunterState['work'] {
    return this.parts.interactions.work;
  }
  get isHeld(): boolean {
    return this.parts.wounds.heldBy !== undefined;
  }
  get charge(): number {
    return this.parts.hammer.charge;
  }
  get hook(): HunterState['hook'] {
    return this.parts.hook;
  }
  get carrying(): HunterState['carrying'] {
    return this.parts.cargo.carried;
  }
  get isScalded(): boolean {
    return this.parts.wounds.isScalded;
  }
  get isSheltered(): boolean {
    return this.parts.wounds.isSheltered;
  }
  get isInvulnerable(): boolean {
    return this.parts.wounds.isInvulnerable;
  }

  get locomotion(): HunterState['locomotion'] {
    const { body, facing, hunter } = this.run;
    const flat: Position = [body.velocity[0], 0, body.velocity[2]];
    const speed = Math.hypot(flat[0], flat[2]);
    const gait: Gait =
      speed < 0.25 ? 'stand' : speed > (hunter.move.walk + hunter.move.run) / 2 ? 'run' : 'walk';
    return {
      gait,
      speed,
      right: dot(flat, rightOf(facing)),
      forward: dot(flat, headingOf(facing)),
      isWading: body.isWading,
      isGrounded: body.isGrounded,
    };
  }

  get lookAt(): Position | undefined {
    const { hook, wounds } = this.parts;
    if (hook.aimed) return hook.aimed.sphere.position;
    const { attacker } = wounds;
    return attacker && !attacker.isDead && planar(attacker.position, this.position) < NOTICE
      ? attacker.position
      : undefined;
  }

  /** 能腾出手来：没被抓、没倒、没泡在水里。 */
  get isAble(): boolean {
    const { wounds } = this.parts;
    return !wounds.isDown && !wounds.heldBy && wounds.drowning === undefined && this.run.body.isGrounded;
  }

  update(dt: number): void {
    const { run, parts } = this;
    const { action, controls } = run;
    Object.assign(this.aim, { yaw: controls.intent.yaw, pitch: controls.intent.pitch });
    action.update(dt);
    const heading = this.wantedYaw();
    if (this.isAble) this.act(heading ?? controls.intent.yaw);
    parts.hammer.update(dt, heading ?? controls.intent.yaw);
    if (!parts.wounds.heldBy && parts.wounds.drowning === undefined) this.travel(heading, dt);
    this.keepClear();
    this.tire(dt);
  }

  /** 怪物看得见的替身：倒地时拿掉，它们就不追着打了。 */
  showToCreatures(isVisible: boolean): void {
    const { world, entity, hunter } = this.run;
    const isShown = world.get(entity, PreyMark) !== undefined;
    if (isVisible === isShown) return;
    if (!isVisible) world.remove(entity, PreyMark);
    else
      world.set(entity, PreyMark, {
        radius: hunter.radius,
        height: hunter.height,
        control: 'player',
        health: 1,
        isEvading: false,
      });
  }

  /** 位置写回场景，再告诉怪人还剩几成血、是不是正滚着。 */
  place(): void {
    const { world, entity, body, facing, action } = this.run;
    const { position, rotation } = world.require(entity, Transform);
    position.set(body.position);
    quat.fromEuler(0, facing, 0, 'xyz', rotation);
    const mark = world.get(entity, PreyMark);
    if (!mark) return;
    mark.health = this.health / this.healthMax;
    mark.isEvading = action.is('roll') && this.isInvulnerable;
  }

  /** 想往哪走，世界里的朝向；没推方向键就没有。 */
  private wantedYaw(): number | undefined {
    const { right, forward, yaw } = this.run.controls.intent;
    if (Math.hypot(right, forward) < 0.1) return undefined;
    return yaw - Math.atan2(right, forward);
  }

  private act(wanted: number): void {
    const { run, parts } = this;
    const { action } = run;
    if (action.is('climb_out', 'hurt_heavy') && !action.canCancel) return;
    const isWorking = parts.interactions.work !== undefined;
    if (!parts.cargo.carried) {
      if (this.tryRoll(wanted)) return;
      if (!isWorking && (parts.hammer.tryStart(wanted) || parts.hook.tryThrow())) return;
    }
    // 收招时一走动就断掉后半截，不粘手
    if (this.wantedYaw() !== undefined && action.canCancel && !action.freesLegs) action.stop();
  }

  private tryRoll(wanted: number): boolean {
    const { action, controls, emit, body } = this.run;
    if (!controls.has('roll')) return false;
    const { timing } = action;
    const canRegret = timing?.hit !== undefined && action.elapsed < timing.hit[0] * REGRET;
    if (!action.canCancel && !canRegret) return false;
    controls.take('roll');
    this.run.facing = this.wantedYaw() === undefined ? this.run.facing : wanted;
    action.start('roll');
    emit({ type: 'action', name: 'roll', position: [...body.position] });
    return true;
  }

  private travel(heading: number | undefined, dt: number): void {
    const { run, parts } = this;
    const { action, body, controls, hunter } = run;
    const { move } = hunter;
    const isWorking = parts.interactions.work !== undefined;
    if (!action.freesLegs || parts.wounds.isDown || isWorking) {
      const forward = headingOf(run.facing);
      if (heading !== undefined && action.within(action.timing?.turn)) this.turn(heading, move.turn, dt);
      const response = action.drive === 0 ? 10 : 30;
      body.update([forward[0] * action.drive, forward[2] * action.drive], response, dt);
      return;
    }
    const isAiming = action.is('hook_throw', 'charge');
    const speed = heading === undefined ? 0 : this.pace(isAiming);
    const face = isAiming ? controls.intent.yaw : heading;
    if (face !== undefined) this.turn(face, move.turn, dt);
    const direction = headingOf(heading ?? run.facing);
    body.update([direction[0] * speed, direction[2] * speed], move.response, dt);
    this.step(dt);
  }

  /** 这会儿走多快：扛着、瞄着、蹚水都慢。 */
  private pace(isAiming: boolean): number {
    const { controls, hunter, body } = this.run;
    const { move } = hunter;
    const isRunning = controls.intent.isRunning && !isAiming;
    let speed = this.parts.cargo.carried ? move.laden : isRunning ? move.run : move.walk;
    if (isAiming) speed *= move.busy;
    if (body.isWading) speed *= move.wading;
    return speed;
  }

  private turn(goal: number, rate: number, dt: number): void {
    const left = turnBetween(this.run.facing, goal);
    this.run.facing += Math.max(-rate * dt, Math.min(rate * dt, left * follow(18, dt)));
  }

  private step(dt: number): void {
    const { gait, speed } = this.locomotion;
    const { body, emit } = this.run;
    if (gait === 'stand' || !body.isGrounded) {
      this.walked = STRIDE.walk / 2;
      return;
    }
    this.walked += speed * dt;
    if (this.walked < STRIDE[gait]) return;
    this.walked -= STRIDE[gait];
    emit({
      type: 'footstep',
      position: [...body.position],
      surface: body.surface,
      isRunning: gait === 'run',
      isLaden: this.parts.cargo.carried !== undefined,
    });
  }

  /** 走不进怪的身子里。 */
  private keepClear(): void {
    const { foes, body, hunter } = this.run;
    if (this.parts.wounds.heldBy) return;
    for (const foe of foes.within(body.position, 1)) {
      const { block } = foe.config;
      const gap = planar(foe.position, body.position);
      const overlap = block + hunter.radius - gap;
      if (block === 0 || overlap <= 0 || gap < 1e-3 || Math.abs(foe.position[1] - body.position[1]) > 1.6)
        continue;
      const away = headingOf(yawTo(foe.position, body.position));
      body.nudge(away[0] * overlap * 0.4, away[2] * overlap * 0.4);
    }
  }

  private tire(dt: number): void {
    const { action } = this.run;
    const isBusy = action.is('swing_1', 'swing_2', 'swing_3', 'smash', 'roll') || this.parts.cargo.carried;
    const effort = isBusy ? 0.07 : this.locomotion.gait === 'run' ? 0.03 : -0.09;
    this.fatigue = Math.min(1, Math.max(0, this.fatigue + effort * dt));
  }
}
