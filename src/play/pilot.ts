import type { GameState } from '#game';
import { clamp, nearestTo, planar, type ReadonlyVec3, turnBetween, yawTo } from './math.ts';
import { PilotKing } from './pilotKing.ts';
import { PITCH_RANGE } from './hunter/intent.ts';
import type { PlaySession } from './session.ts';
import type { Foe } from './scene/creatures.ts';

/** 贴到多近开打，米。 */
const FIGHT_RANGE = 1.5;
const TURN_RATE = 9;
/** 想往前却这么久没挪开半米，就侧着走这么久，秒。 */
const STUCK_AFTER = 1.2;
const SIDESTEP = 0.8;
const LEFT_ALONE: ReadonlySet<string> = new Set(['drop', 'leave', 'wind']);
/** 主触腕在地上，要去扛。 */
const TO_LIFT: ReadonlySet<string> = new Set(['lift_arm', 'pick_up']);

type Route = readonly (readonly [number, number])[];

/**
 * 自动试玩：只用人也有的输入（方向键、鼠标、左右键、E、空格），从推门打到结账。
 * 无显卡的测试和浏览器里的试玩都用它；怎么打不求漂亮，求走得通。
 */
export class Pilot {
  private readonly session: PlaySession;
  private readonly king: PilotKing;
  /** 走到路线的第几段；不知道就从最近的找起。 */
  private leg: number | undefined;
  private clock = 0;
  private stuckFor = 0;
  private sideFor = 0;
  private side = 1;
  private last: ReadonlyVec3 = [0, 0, 0];

  constructor(session: PlaySession) {
    this.session = session;
    this.king = new PilotKing(session, this);
  }

  private get state(): GameState {
    return this.session.state;
  }

  /** 每个固定步之前调一次。isStaying：不赶路，等怪过来。 */
  update(dt: number, isStaying = false): void {
    this.clock += dt;
    const { controls } = this.session;
    Object.assign(controls.intent, {
      right: 0,
      forward: 0,
      isRunning: false,
      isUseHeld: false,
      isAttackHeld: false,
    });
    if (this.state.mode !== 'playing') return;
    // 倒下后回到远处的屋檐下，路线从那里重新找起
    if (this.state.hunter.health <= 0) {
      this.leg = undefined;
      return;
    }
    if (this.useNearby()) return;
    if (!this.king.update(dt) && !this.fight(dt) && !isStaying) this.travel(dt);
    this.sidestep(dt);
  }

  /** 朝一处走。 */
  goTo(x: number, z: number, dt: number, isRunning = true): boolean {
    const { hunter } = this.state;
    const gap = Math.hypot(hunter.position[0] - x, hunter.position[2] - z);
    if (gap < 0.6) return true;
    this.look(yawTo(hunter.position, [x, 0, z]), 0, dt);
    Object.assign(this.session.controls.intent, { forward: 1, isRunning });
    return false;
  }

  private look(yaw: number, pitch: number, dt: number): void {
    const { intent } = this.session.controls;
    intent.yaw += clamp(turnBetween(intent.yaw, yaw), -TURN_RATE * dt, TURN_RATE * dt);
    intent.pitch = clamp(pitch, ...PITCH_RANGE);
  }

  /** 提示里能做的就做。放下、空手收工不算；绕缆要掐着下雨，归打旧王那一段管。 */
  private useNearby(): boolean {
    const { prompt, sky, hunter } = this.state;
    if (!prompt || LEFT_ALONE.has(prompt.verb)) return false;
    // 雨里先不割，躲完再说
    if (sky.stage === 'rain' && !hunter.isSheltered && prompt.verb === 'carve') return false;
    const { controls } = this.session;
    if (prompt.progress === undefined) {
      if (Math.floor(this.clock * 4) !== Math.floor((this.clock - 1 / 60) * 4)) controls.press('use');
    } else controls.intent.isUseHeld = true;
    return true;
  }

  private threat(): Foe | undefined {
    const { hunter } = this.state;
    if (hunter.carrying) return undefined;
    return this.session.foes.all
      .filter(
        (foe) => !foe.isDead && !foe.isBoss && !foe.tags.some((tag) => /hidden|disguised|tucked/.test(tag)),
      )
      .filter((foe) => Math.abs(foe.position[1] - hunter.position[1]) < 1.6)
      .sort((a, b) => planar(a.position, hunter.position) - planar(b.position, hunter.position))
      .find((foe) => planar(foe.position, hunter.position) < 4.5);
  }

  /** 近处有怪就打；它出手就滚开。 */
  private fight(dt: number): boolean {
    const foe = this.threat();
    if (!foe) return false;
    this.strikeAt(foe.position, foe.tags.includes('attack'), foe.config.block, dt);
    return true;
  }

  strikeAt(position: ReadonlyVec3, isAttacking: boolean, block: number, dt: number): void {
    const { hunter } = this.state;
    const { controls } = this.session;
    const gap = planar(position, hunter.position);
    this.look(yawTo(hunter.position, position), -0.1, dt);
    if (isAttacking && Math.floor(this.clock * 1.3) !== Math.floor((this.clock - dt) * 1.3)) {
      controls.intent.right = this.clock % 6 < 3 ? 1 : -1;
      controls.press('roll');
      return;
    }
    if (gap > FIGHT_RANGE + block) controls.intent.forward = 1;
    else if (hunter.action.name === 'none' || hunter.action.elapsed > 0.45) controls.press('attack');
  }

  /** 沿关卡写好的路去找旧王；扛着肉就原路回来。快下雨就先去近处的屋檐躲着。 */
  private travel(dt: number): void {
    const { hunter, sky } = this.state;
    const route = this.session.level.routes.to_king;
    const isRainy = sky.stage === 'rain' || (sky.stage === 'warning' && sky.rainIn < 4);
    if (isRainy && hunter.isSheltered) return;
    if (isRainy) {
      this.takeShelter(dt);
      this.leg = undefined;
      return;
    }
    this.leg ??= nearestLeg(route, hunter.position);
    const { goal, last } = this.destination(route);
    const [x, , z] = this.leg === goal && last ? last : [route[this.leg][0], 0, route[this.leg][1]];
    if (this.goTo(x, z, dt)) this.leg += Math.sign(goal - this.leg);
  }

  /** 这会儿该去路线上的哪一段；肉掉在路边时，到了那段再直接走过去。 */
  private destination(route: Route): { goal: number; last?: ReadonlyVec3 } {
    const { hunter, objective, waypoint } = this.state;
    if (hunter.carrying) return { goal: 0 };
    if (!TO_LIFT.has(objective) || !waypoint) return { goal: route.length - 1 };
    return { goal: nearestLeg(route, waypoint), last: waypoint };
  }

  /** 往最近的屋檐跑。 */
  private takeShelter(dt: number): void {
    const eaves = this.session.level.checkpoints.map(({ position }) => position);
    const [x, , z] = nearestTo(eaves, this.state.hunter.position);
    this.goTo(x, z, dt);
  }

  /** 顶在柱子上走不动，就往旁边挪几步；一次往左，一次往右。 */
  private sidestep(dt: number): void {
    const { intent } = this.session.controls;
    const { position } = this.state.hunter;
    if (intent.forward === 0 || planar(position, this.last) > 0.5) {
      this.last = [...position];
      this.stuckFor = 0;
    }
    this.stuckFor += dt;
    if (this.stuckFor > STUCK_AFTER) [this.stuckFor, this.sideFor, this.side] = [0, SIDESTEP, -this.side];
    this.sideFor -= dt;
    if (this.sideFor > 0) intent.right = this.side;
  }
}

function nearestLeg(route: Route, [x, , z]: ReadonlyVec3): number {
  const gaps = route.map((point) => Math.hypot(point[0] - x, point[1] - z));
  return gaps.indexOf(Math.min(...gaps));
}
