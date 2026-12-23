import { chestOf } from './combat/aim.ts';
import { PITCH_RANGE } from './hunter/intent.ts';
import { clamp, distance, nearestTo, planar, type ReadonlyVec3, turnBetween, yawTo } from './math.ts';
import type { Pilot } from './pilot.ts';
import type { PlaySession } from './session.ts';
import type { Foe, HurtSphere } from './scene/creatures.ts';

/** 锤子够得着的高低差、远近，米。 */
const REACH_HEIGHT = 1.2;
const REACH = 1.7;
/** 离它这么远以内才管，倒地回去了就先照路线走过来，米。 */
const ARENA = 18;
/** 它起手以后过这么久滚开，秒：抓人来得快，横扫、砸地慢一点。 */
const DODGE_GRAB_AT = 0.98;
const DODGE_AT = 1.2;
/** 离下雨还剩这么多秒开始绕：早一点摔下来，它也会等着淋。 */
const WIND_BEFORE_RAIN = 20;
/** 雨里绕，至少还要下这么久，不然拽下来已经淋不软。 */
const RAIN_WORTH = 14;
/** 等它出招时站在它跟前多远。 */
const STANDOFF = 5;

/** 自动试玩打 Boss：砸垂到跟前的腕，断够了钩住去绕，拽下来躲进干地砸软处。 */
export class PilotKing {
  private readonly session: PlaySession;
  private readonly pilot: Pilot;
  private attack = '';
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
    if (planar(boss.position, this.position) > ARENA) return false;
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
    // 一招接一招时中间不停，换了招也从头数
    const isSame = boss.state === this.attack;
    this.attack = boss.state;
    this.attackFor = boss.tags.includes('attack') ? (isSame ? before : 0) + dt : 0;
    const moment = boss.state.startsWith('grab') ? DODGE_GRAB_AT : DODGE_AT;
    if (this.attackFor < moment || this.attackFor - dt >= moment) return false;
    const { controls } = this.session;
    controls.intent.yaw = yawTo(this.position, boss.position);
    controls.intent.right = Math.sin(this.session.state.elapsed) > 0 ? 1 : -1;
    controls.press('roll');
    return true;
  }

  private breakLegs(boss: Foe, dt: number): void {
    // 下雨它缩上去，够不着，自己也去躲
    if (this.session.state.sky.stage === 'rain' && boss.tags.includes('hiding')) {
      if (!this.session.state.hunter.isSheltered) this.shelter(dt);
      return;
    }
    const target = this.lowest(boss, ({ part }) => part.startsWith('arm'), 4);
    if (target) this.hammer(target, dt);
    else this.stand(boss, STANDOFF, dt);
  }

  /** 先钩住，再走到最近的锚点边按住 E。 */
  private haul(boss: Foe, dt: number): void {
    const { controls, state } = this.session;
    const { hook, isSheltered } = state.hunter;
    if (state.sky.stage === 'rain' && state.sky.clearIn < RAIN_WORTH) {
      if (!isSheltered) this.shelter(dt);
      return;
    }
    if (hook.phase === 'latched') {
      const [x, , z] = nearestTo(this.session.anchors, this.position);
      // 晴天拽下来它淋不软，又爬回去；掐着快下雨再绕
      if (state.prompt?.verb === 'wind') controls.intent.isUseHeld = state.sky.rainIn < WIND_BEFORE_RAIN;
      else if (!this.leaveHut(dt)) this.pilot.goTo(x, z, dt);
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

  /** 躲进跟前那个棚子。别的屋檐和它隔着桥墩，躲过去就绕不回来了。 */
  private shelter(dt: number): void {
    const { checkpoints, boss } = this.session.level;
    const hut = checkpoints.find(({ id }) => id === boss.ease.checkpoint)!;
    this.pilot.goTo(hut.position[0], hut.position[2], dt);
  }

  /** 棚子朝锚点那面是墙，得先绕出棚口。 */
  private leaveHut(dt: number): boolean {
    const [door, out] = this.session.level.routes.hut_out;
    const [x, y, z] = this.position;
    if (y < 0.3 || z > out[1] || x > door[0] + 1) return false;
    const [goalX, goalZ] = x < door[0] - 0.7 ? door : out;
    return !this.pilot.goTo(goalX, goalZ, dt);
  }

  /** 没软就在它跟前等着，下雨先躲；软了就钻到它撑起来的底下打。 */
  private strikeCrown(boss: Foe, isSoft: boolean, dt: number): void {
    const { crown } = this.session.level.boss;
    const target = boss.sphereOf(crown, this.position);
    if (!target) return;
    const { sky, hunter } = this.session.state;
    if (isSoft) this.hammer(target, dt);
    else if (sky.stage !== 'clear' && sky.rainIn < 2) {
      if (!hunter.isSheltered) this.shelter(dt);
    } else if (planar(target.position, this.position) > 2)
      this.pilot.goTo(target.position[0], target.position[2], dt);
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
    intent.pitch = clamp(Math.atan2(goal[1] - chest[1], planar(goal, chest)), ...PITCH_RANGE);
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
