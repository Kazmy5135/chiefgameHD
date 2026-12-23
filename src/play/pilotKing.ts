import { chestOf } from './combat/aim.ts';
import { clamp, distance, planar, type ReadonlyVec3, turnBetween, yawTo } from './math.ts';
import type { Pilot } from './pilot.ts';
import type { PlaySession } from './session.ts';
import type { Foe, HurtSphere } from './scene/creatures.ts';

/** 锤子够得着的高低差、远近，米。 */
const REACH_HEIGHT = 1.2;
const REACH = 1.7;
/** 它起手以后过这么久滚开，秒。 */
const DODGE_AT = 0.75;
/** 等它出招时站在它跟前多远。 */
const STANDOFF = 5;

/** 自动试玩打 Boss：砸垂到跟前的腕，断够了钩住去绕，拽下来躲进干地砸软处。 */
export class PilotKing {
  private readonly session: PlaySession;
  private readonly pilot: Pilot;
  private attackFor = 0;

  constructor(session: PlaySession, pilot: Pilot) {
    this.session = session;
    this.pilot = pilot;
  }

  /** 管了这一步就返回 true。 */
  update(dt: number): boolean {
    const { boss: state } = this.session.state;
    const { boss } = this.session.foes;
    if (!boss || !state || state.stage === 'dying') return false;
    if (state.stage === 'hard' || state.stage === 'soft') this.strikeCrown(boss, state.stage === 'soft', dt);
    else if (this.dodge(boss, dt)) return true;
    else if (state.stage === 'drag') this.haul(boss, dt);
    else this.breakLegs(boss, dt);
    return true;
  }

  private get position(): ReadonlyVec3 {
    return this.session.state.hunter.position;
  }

  private dodge(boss: Foe, dt: number): boolean {
    const before = this.attackFor;
    this.attackFor = boss.tags.includes('attack') ? before + dt : 0;
    if (before >= DODGE_AT || this.attackFor < DODGE_AT) return false;
    const { controls } = this.session;
    controls.intent.yaw = yawTo(this.position, boss.position);
    controls.intent.right = Math.sin(this.session.state.elapsed) > 0 ? 1 : -1;
    controls.press('roll');
    return true;
  }

  private breakLegs(boss: Foe, dt: number): void {
    const target = this.lowest(boss, ({ part }) => part.startsWith('arm'), 4);
    if (target) this.hammer(target, dt);
    else this.stand(boss, STANDOFF, dt);
  }

  /** 先钩住，再走到最近的锚点边按住 E。 */
  private haul(boss: Foe, dt: number): void {
    const { controls, level, state } = this.session;
    const { hook } = state.hunter;
    if (hook.phase === 'latched') {
      const [x, , z] = nearestTo(level.boss.anchors, this.position);
      if (state.prompt?.verb === 'wind') controls.intent.isUseHeld = true;
      else this.pilot.goTo(x, z, dt);
      return;
    }
    if (hook.phase !== 'idle' || hook.cooldown > 0) return this.stand(boss, 9, dt);
    const limb = boss
      .spheres()
      .sort((a, b) => distance(a.position, this.position) - distance(b.position, this.position))[0];
    this.aim(limb.position, dt);
    if (hook.canReach) controls.press('hook');
    else if (planar(limb.position, this.position) > 3) controls.intent.forward = 1;
  }

  private strikeCrown(boss: Foe, isSoft: boolean, dt: number): void {
    const patch = this.session.state.boss?.dryPatch;
    if (!patch) return;
    const crown = boss.sphereOf(this.session.level.boss.crown, this.position);
    if (crown && isSoft) this.hammer(crown, dt);
    else if (planar(patch.center, this.position) > 1.6) this.pilot.goTo(patch.center[0], patch.center[2], dt);
  }

  /** 走到够得着再抡。 */
  private hammer(target: HurtSphere, dt: number): void {
    const { controls, state } = this.session;
    this.aim(target.position, dt);
    if (planar(target.position, this.position) - target.radius > REACH - 0.3) controls.intent.forward = 1;
    else if (state.hunter.action.name === 'none' || state.hunter.action.elapsed > 0.45)
      controls.press('attack');
  }

  private stand(boss: Foe, range: number, dt: number): void {
    const { intent } = this.session.controls;
    this.aim(boss.position, dt);
    const gap = planar(boss.position, this.position);
    if (Math.abs(gap - range) > 0.6) intent.forward = gap > range ? 1 : -1;
  }

  private aim(goal: ReadonlyVec3, dt: number): void {
    const { intent } = this.session.controls;
    const chest = chestOf(this.session);
    intent.yaw += clamp(turnBetween(intent.yaw, yawTo(this.position, goal)), -9 * dt, 9 * dt);
    intent.pitch = Math.atan2(goal[1] - chest[1], planar(goal, chest));
  }

  /** 垂到够得着的高度、离人最近的一处。 */
  private lowest(boss: Foe, fits: (sphere: HurtSphere) => boolean, within: number): HurtSphere | undefined {
    const chest = chestOf(this.session);
    return boss
      .spheres()
      .filter((sphere) => fits(sphere) && Math.abs(sphere.position[1] - chest[1]) < REACH_HEIGHT)
      .filter(({ position }) => planar(position, chest) < within)
      .sort((a, b) => planar(a.position, chest) - planar(b.position, chest))[0];
  }
}

function nearestTo(points: readonly ReadonlyVec3[], from: ReadonlyVec3): ReadonlyVec3 {
  return [...points].sort((a, b) => planar(a, from) - planar(b, from))[0];
}
