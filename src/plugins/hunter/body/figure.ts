import type { Random } from '#engine';
import {
  Bumpers,
  clamp,
  DEGREES,
  Drag,
  follow,
  Gaze,
  type Ground,
  LifeSigns,
  Pose,
  quat,
  Recoil,
  SpringBank,
  SpringChain,
  unrotate,
  type Vec3,
  vec3,
  wrapAngle,
  yawRotation,
} from '../../creatures/kit.ts';
import type { HunterDefinition } from '../definition.ts';
import type { HunterState } from '../hunterState.ts';
import { Layers } from '../motion/layers.ts';
import type { Footfall, StrideRoot } from '../stride/stride.ts';
import { Balance } from './balance.ts';
import { Hands } from './hands.ts';
import { HunterLegs } from './legs.ts';
import { Trail } from './trail.ts';

/** 上下台阶时画面上的高度追真实高度有多快，1/秒。 */
const CLIMB_RATE = 13;
/** 离得比这还远就是传送（重来、换段），直接站过去，米。 */
const TELEPORT = 2.5;

/** 脚下的地。台沿外面脚当成平着伸出去，不去够；铁链按 open，没有东西托着就往下掉。 */
export interface Footing extends Ground {
  readonly open?: Ground;
}

/** 猎手的身子：读人物状态，出骨架姿态。不碰引擎，也不改状态。接引擎的在 bridge/。 */
export class Figure {
  readonly definition: HunterDefinition;
  readonly pose: Pose;
  /** 上一步的姿态，画面在两步之间插值。 */
  readonly previousPose: Pose;
  readonly legs: HunterLegs;
  readonly trail: Trail;
  private readonly layers: Layers;
  private readonly springs: SpringBank;
  private readonly turned: Float64Array;
  private readonly life: LifeSigns;
  private readonly recoil: Recoil;
  private readonly drag: Drag;
  private readonly gaze: Gaze;
  private readonly neck: readonly { from: number; to: number; share: number }[];
  private readonly balance: Balance;
  private readonly balanced: readonly number[];
  private readonly hands: Hands;
  private readonly bumpers: Bumpers;
  private readonly cloth: readonly SpringChain[];
  private readonly channel: Readonly<Record<'life' | 'chest' | 'aim', number>>;
  private yaw = 0;
  private height = 0;
  private settled = false;

  constructor(definition: HunterDefinition, random: Random) {
    const { rig, config } = definition;
    const { channels, skeleton } = rig;
    this.definition = definition;
    this.pose = new Pose(skeleton);
    this.previousPose = new Pose(skeleton);
    this.legs = new HunterLegs(rig, config);
    this.trail = new Trail(skeleton, config.chain);
    this.layers = new Layers(definition);
    this.springs = new SpringBank(rig.tunings, rig.min, rig.max);
    this.turned = new Float64Array(channels.size);
    this.life = new LifeSigns(config.life, channels, random.fork());
    this.recoil = new Recoil(config.recoil, channels);
    this.drag = new Drag(config.drag, channels);
    this.gaze = new Gaze(rig, random.fork());
    this.neck = config.neck.map(({ from, to, share }) => ({
      from: channels.indexOf(from),
      to: channels.indexOf(to),
      share,
    }));
    this.balance = new Balance(config.weight);
    this.balanced = Balance.channels.map((name) => channels.indexOf(name));
    this.hands = new Hands(rig, config);
    this.bumpers = new Bumpers(config.bumpers, skeleton);
    this.cloth = [...rig.chains.values()].map((chain) => new SpringChain(skeleton, chain));
    this.channel = {
      life: channels.indexOf('life'),
      chest: channels.indexOf('chest.yaw'),
      aim: channels.indexOf('aim'),
    };
  }

  /** 各通道此刻的值。 */
  get values(): Float64Array {
    return this.springs.value;
  }

  /** 挨了一下：direction 是力往哪推，世界坐标；impact 是轻重。 */
  hit(direction: Readonly<Vec3>, impact: number): void {
    const force = vec3.scale(vec3.normalize(direction as Vec3), impact);
    this.recoil.hit(unrotate(force, yawRotation(this.yaw)), { part: '', weak: false });
  }

  step(state: HunterState, ground: Footing, dt: number): Footfall[] {
    const { pose, legs, springs } = this;
    this.previousPose.copyFrom(pose);
    if (vec3.distance(pose.originPosition, state.position as Vec3) > TELEPORT) this.settled = false;
    const root = this.follow(state, dt);
    const goal = this.animate(state, root, dt);
    if (this.settled) springs.update(goal, dt);
    else {
      springs.reset(goal);
      this.drag.reset(goal);
      legs.reset(root, springs.value, ground);
      this.trail.reset();
    }
    const footfalls = legs.step(pose, root, springs.value, ground, dt);
    this.balance.update(root, legs.stride, footfalls, dt);
    this.assemble(state, root, ground, dt);
    if (!this.settled) this.previousPose.copyFrom(pose);
    this.settled = true;
    return footfalls;
  }

  /** 身子跟着状态走：朝向和高低追得慢一点，不会一格一格地跳。 */
  private follow({ position, yaw, velocity }: HunterState, dt: number): StrideRoot {
    const { rate } = this.definition.config.turn;
    const before = this.yaw;
    if (this.settled) {
      this.yaw = wrapAngle(this.yaw + wrapAngle(yaw - this.yaw) * follow(rate, dt));
      this.height += (position[1] - this.height) * follow(CLIMB_RATE, dt);
    } else {
      this.yaw = yaw;
      this.height = position[1];
    }
    return {
      position: [position[0], this.height, position[2]],
      rotation: yawRotation(this.yaw),
      velocity: [velocity[0], 0, velocity[2]],
      yaw: this.yaw,
      yawRate: this.settled ? wrapAngle(this.yaw - before) / dt : 0,
    };
  }

  /** 各层动作加上呼吸、重心、受击、注视，合成每个通道的目标。 */
  private animate(state: HunterState, root: StrideRoot, dt: number): Float64Array {
    const { config } = this.definition;
    const { stride } = this.legs;
    const speed = Math.hypot(root.velocity[0], root.velocity[2]);
    const beat = { phase: stride.phase, moving: stride.moving, speed };
    const goal = Float64Array.from(this.layers.update(state, beat, dt));
    this.life.add(goal, goal[this.channel.life] * (1 + state.tired * config.tiredBreath), dt);
    this.recoil.add(goal, dt);
    this.balanced.forEach((channel, i) => {
      goal[channel] += this.balance.offsets[i];
    });
    const { chest, aim } = this.channel;
    // 胯拧过去多少，胸口就拧回来多少，枪口一样始终朝前；真朝向先到，上身领着转。
    const lag = wrapAngle(state.yaw - this.yaw) / DEGREES;
    goal[chest] += clamp(lag * config.turn.lead, -30, 30) - this.balance.offsets[4] * 0.8;
    goal[aim] *= -state.aimPitch / DEGREES;
    this.drag.add(goal, this.values, dt);
    this.gaze.add(goal, this.pose, state.focus, dt);
    for (const { from, to, share } of this.neck) {
      goal[to] += goal[from] * share;
      goal[from] *= 1 - share;
    }
    return goal;
  }

  private assemble(state: HunterState, root: StrideRoot, ground: Footing, dt: number): void {
    const { pose, hands } = this;
    const { rig } = this.definition;
    const { values } = this;
    rig.spin(values, this.turned, dt);
    rig.apply(values, this.turned, pose);
    vec3.copy(root.position as Vec3, pose.originPosition);
    quat.copy(root.rotation, pose.originRotation);
    hands.twist(pose, values);
    hands.stow(pose, values, state.hookOut);
    pose.updateWorld();
    this.bumpers.apply(pose, ground);
    this.legs.solve(pose, values, ground, dt);
    pose.updateWorld();
    hands.reach(pose, values, state.handles);
    hands.support(pose, values);
    for (const flap of this.cloth) {
      if (this.settled) flap.update(pose, undefined, dt);
      else flap.reset(pose);
    }
    this.trail.update(pose, ground.open ?? ground, dt);
    pose.updateWorld();
  }
}
