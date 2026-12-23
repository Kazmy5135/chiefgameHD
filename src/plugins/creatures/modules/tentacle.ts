import { FIXED_STEP, type Random } from '#engine';
import type { Ground } from '../creature/ground.ts';
import type { Wall } from '../creature/holds.ts';
import { DEGREES, follow, lerp, saturate, smoothstep } from '../math/scalar.ts';
import {
  orientation,
  quat,
  type Quat,
  rotate,
  unrotate,
  UP,
  type Vec3,
  vec3,
  yawRotation,
} from '../math/vector.ts';
import { isLeft, mirrorName } from '../rig/mirror.ts';
import type { Pose } from '../rig/pose.ts';
import type { Rig } from '../rig/rig.ts';
import { coil, contactCarried, contactPost, type Contact } from './coil.ts';
import { bridge, placeAt } from './curve.ts';
import { Hand } from './hand.ts';
import { Strand, type StrandStep } from './strand.ts';
import { boneNames, TENTACLE_CHANNELS, type TentacleConfig, tipName } from './tentacleSchema.ts';
import { Delay, homeDirection, type Read, TentacleShape } from './tentacleShape.ts';

/** 被缠的目标：一根竖着的柱子。 */
export interface Post {
  /** 脚底。 */
  readonly position: Readonly<Vec3>;
  readonly radius: number;
}

export interface TentacleStep {
  readonly pose: Pose;
  readonly values: ArrayLike<number>;
  readonly target: Post | undefined;
  readonly ground: Ground;
  /** 插不进去的面。 */
  readonly walls?: readonly Wall[];
  /** 正卷着人：人跟着腕走。 */
  readonly carrying: boolean;
  /** 沿着别处给的走向，世界坐标；见 TentacleShape。 */
  readonly base?: readonly Vec3[];
  /** 梢部钉在这个世界坐标上，如挂在梁上的钩。 */
  readonly pin?: Readonly<Vec3>;
}

/** 落点跟着目标挪得多快，1/秒。 */
const TRACK_RATE = 9;
/** 够目标时来回算几遍。 */
const REACH_ROUNDS = 5;
/** 旁边有墙时要多算几遍，长度和不穿墙才都满足。 */
const WALL_ROUNDS = 12;
/** 够东西时最多伸到全长的几成。 */
const SLACK = 0.97;
const GRAVITY = 9.8;
/** 两头都钉住的链子比直线距离长几成。 */
const PIN_SLACK = 1.025;
/** 最多记多久以前的形状，秒。 */
const MEMORY = 3;
/** 软过几成就算随着惯性荡，得早早避开墙。 */
const ADRIFT = 0.3;
/** 换手时垂下来软到几成。 */
const DROOP = 0.85;
/** 接触点之前多少节开始把腹面转过去。 */
const TURN_AHEAD = 6;

/**
 * 一条触腕。每一步：
 *   通道 → 各节方向（根段、中段、梢段的弯曲加行波）→ 梢部去够目标
 *   → 一节比一节晚（力从根传到梢）→ 抓抓点、缠东西 → 带惯性的节点链 → 骨骼
 */
export class Tentacle {
  readonly id: string;
  readonly config: TentacleConfig;
  readonly hand = new Hand();
  strand: Strand;
  /** 卷着的东西的中心；还没开始卷就没有。 */
  graspCenter: Vec3 | undefined;
  /** 梢部的落点，世界坐标；预警画在这里。 */
  readonly goal: Vec3 = [0, 0, 0];
  private readonly parent: number;
  private readonly root: number;
  private readonly channels: Readonly<Record<string, number>>;
  private readonly shape: TentacleShape;
  private readonly delay = new Delay(MEMORY, FIXED_STEP);
  private readonly spin: number;
  private readonly locked: Vec3 = [0, 0, 0];
  private hasGoal = false;
  private settled = false;

  constructor(rig: Rig, id: string, config: TentacleConfig, random: Random) {
    const { skeleton } = rig;
    this.id = id;
    this.config = config;
    const bones = boneNames(config).map((name) => skeleton.indexOf(name));
    this.strand = new Strand(skeleton, bones, skeleton.indexOf(tipName(config)), config);
    this.root = bones[0];
    this.parent = skeleton.parents[bones[0]];
    this.channels = Object.fromEntries(
      TENTACLE_CHANNELS.map(({ name }) => [name, rig.channels.indexOf(`${id}.${name}`)]),
    );
    const left = isLeft(id);
    const sense = left && mirrorName(id) !== id ? -1 : 1;
    const { azimuth } = homeDirection(skeleton.offset[bones[1]]);
    this.shape = new TentacleShape(config, azimuth, sense, random);
    this.spin = -sense;
  }

  /** 贴着抓点的那一节此刻在哪。 */
  get contactPoint(): Readonly<Vec3> {
    return this.strand.points[this.contactNode];
  }

  /** 这条腕想在哪儿抓，世界坐标。 */
  idealHold(pose: Pose): Vec3 {
    const at = this.config.grip?.at ?? [0, 0, 0];
    return vec3.add(rotate(at, pose.worldRotation[this.parent]), pose.worldPosition[this.parent]);
  }

  /** 被直接挪到了别处：下一步重新摆好，不从老地方甩过来。 */
  reset(): void {
    this.settled = false;
    this.delay.clear();
  }

  update(step: TentacleStep, dt: number): void {
    const { pose, values, ground } = step;
    const read: Read = (channel) => values[this.channels[channel]];
    pose.updateBone(this.root);
    const frame = step.base ? quat.identity() : pose.worldRotation[this.parent];
    const anchor = pose.worldPosition[this.root];
    const stretch = step.pin ? this.slack(anchor, step.pin) : read('stretch');
    this.track(step.target, anchor, read, dt);

    let directions = this.shape.directions(read, step.base, dt);
    directions = this.reach(directions, frame, anchor, read, stretch);
    const grasp = saturate(read('wrap'));
    const lag = this.config.lag * read('lag') * (1 - grasp);
    const points = this.trace(this.trail(directions, step.base, lag, dt), frame, anchor, stretch);
    this.keepOut(points, step.walls, stretch);
    const { pinned, bellies } = this.hold(points, step, grasp, stretch);
    // 换手时整条垂下来，再借着这一荡搭到下一处。
    const limp = Math.max(read('limp'), this.config.grip ? this.hand.slack * DROOP : 0);
    const settings: StrandStep = {
      limp,
      tense: read('tense'),
      gravity: GRAVITY * limp,
      stretch,
      ground,
      walls: step.walls,
      adrift: limp > ADRIFT || (this.hand.moving && this.hand.hold !== undefined),
      pinned,
      bellies,
    };
    if (!this.settled) this.strand.reset(points);
    this.settled = true;
    const rootDirection = vec3.normalize(vec3.sub(points[1], points[0]));
    this.strand.update(points, rootDirection, settings, dt);
    this.strand.write(pose, settings);
  }

  /** 力从根传到梢，一节比一节晚。沿着别处给的走向时，只有弯曲晚，走向本身不晚。 */
  private trail(directions: Vec3[], base: readonly Vec3[] | undefined, lag: number, dt: number): Vec3[] {
    if (!base) return this.delay.pass(directions, lag, dt);
    const frames = base.map((along) => orientation(UP, along));
    const bends = directions.map((direction, i) => unrotate(direction, frames[i]));
    return this.delay.pass(bends, lag, dt).map((bend, i) => rotate(bend, frames[i]));
  }

  /** 吊着时链环自己套紧、放开：总比两头的距离长出一点，才弯得起来。 */
  private slack(anchor: Readonly<Vec3>, pin: Readonly<Vec3>): number {
    const length = this.strand.lengths.reduce((sum, value) => sum + value, 0);
    return (vec3.distance(anchor as Vec3, pin as Vec3) / length) * PIN_SLACK;
  }

  private get contactNode(): number {
    return this.strand.bones.length - Math.min(this.config.coil, this.strand.bones.length - 1);
  }

  /** 落点：绕着目标给的极坐标，锁住以后不再跟。 */
  private track(target: Post | undefined, anchor: Readonly<Vec3>, read: Read, dt: number): void {
    if (target && read('lock') < 0.5) {
      const share = this.hasGoal ? follow(TRACK_RATE, dt) : 1;
      vec3.lerp(this.locked, target.position as Vec3, share, this.locked);
      this.hasGoal = true;
    }
    if (!this.hasGoal) return;
    const near = vec3.sub(anchor as Vec3, this.locked);
    near[1] = 0;
    const outward = rotate(vec3.normalize(near), yawRotation(read('turn') * DEGREES * -this.spin));
    vec3.addScaled(this.locked, outward, read('dist'), this.goal);
    vec3.addScaled(this.goal, UP as Vec3, read('height'), this.goal);
  }

  private reach(
    directions: Vec3[],
    frame: Readonly<Quat>,
    anchor: Readonly<Vec3>,
    read: Read,
    stretch: number,
  ): Vec3[] {
    const effort = saturate(read('reach'));
    if (effort <= 0 || !this.hasGoal) return directions;
    const points = this.trace(directions, frame, anchor, stretch);
    const node = Math.round(lerp(this.contactNode, this.strand.lengths.length, saturate(read('tip'))));
    vec3.lerp(points[node], this.within(anchor, node, stretch), effort, points[node]);
    bridge(points, this.strand.lengths, node, { rounds: REACH_ROUNDS, stretch });
    return directions.map((direction, i) =>
      i < node ? unrotate(vec3.normalize(vec3.sub(points[i + 1], points[i])), frame) : direction,
    );
  }

  /** 够不着的落点收到够得着的地方；整条绷成一根棍子就不像活的了。 */
  private within(anchor: Readonly<Vec3>, node: number, stretch: number): Vec3 {
    const length = this.strand.lengths.slice(0, node).reduce((sum, value) => sum + value, 0);
    const offset = vec3.sub(this.goal, anchor as Vec3);
    const share = Math.min(1, (length * stretch * SLACK) / Math.max(vec3.length(offset), 1e-6));
    return vec3.addScaled(anchor as Vec3, offset, share);
  }

  /** 从根开始按各节方向走出一串节点。 */
  private trace(
    directions: readonly Vec3[],
    frame: Readonly<Quat>,
    anchor: Readonly<Vec3>,
    stretch: number,
  ): Vec3[] {
    const points: Vec3[] = [[...anchor]];
    this.strand.lengths.forEach((length, i) => {
      points.push(vec3.addScaled(points[i], rotate(directions[i], frame), length * stretch));
    });
    return points;
  }

  /** 从根往梢一节节推到墙外，每节长度不变。 */
  private keepOut(points: readonly Vec3[], walls: TentacleStep['walls'], stretch: number): void {
    if (!walls?.length) return;
    this.strand.lengths.forEach((length, i) => {
      this.strand.clearWalls(points[i + 1], i + 1, walls);
      placeAt(points[i], points[i + 1], length * stretch);
    });
  }

  /** 抓抓点、缠目标、钉在钩子上：改写 points 的后半截。 */
  private hold(
    points: Vec3[],
    step: TentacleStep,
    grasp: number,
    stretch: number,
  ): Pick<StrandStep, 'pinned' | 'bellies'> {
    const { lengths } = this.strand;
    if (step.pin) {
      vec3.copy(step.pin as Vec3, points[lengths.length]);
      bridge(points, lengths, lengths.length, { rounds: REACH_ROUNDS, stretch });
      return { pinned: lengths.length };
    }
    const node = this.contactNode;
    const thickness = this.strand.radii[node];
    const grip = this.config.grip && this.hand.grip(thickness);
    if (grip && grip.weight > 0) {
      vec3.lerp(points[node], grip.contact.point as Vec3, grip.weight, points[node]);
      const { walls } = step;
      const clear = (point: Vec3, i: number): void => this.strand.clearWalls(point, i, walls);
      bridge(points, lengths, node, { rounds: walls?.length ? WALL_ROUNDS : REACH_ROUNDS, stretch, clear });
      const bellies = this.lay(points, grip.contact, grip.wrap, grip.weight);
      return { pinned: grip.weight >= 1 ? node : undefined, bellies };
    }
    if (grasp <= 0 || (!step.target && !step.carrying)) {
      this.graspCenter = undefined;
      return {};
    }
    return { bellies: this.lay(points, this.grasp(points, step), grasp, smoothstep(grasp * 3)) };
  }

  private grasp(points: readonly Vec3[], { target, carrying }: TentacleStep): Contact {
    const node = this.contactNode;
    const radius = (this.config.post ?? target?.radius ?? 0) + this.strand.radii[node];
    if (carrying || !target) {
      const along = vec3.sub(points[node], points[node - 1]);
      const { contact, center } = contactCarried(points[node], along, radius, this.spin);
      this.graspCenter = center;
      return contact;
    }
    const center: Vec3 = [target.position[0], this.goal[1], target.position[2]];
    this.graspCenter = center;
    return contactPost(center, radius, points[Math.max(0, node - 2)], this.spin);
  }

  /** 从接触点往梢贴上去，返回各节腹面该朝哪。 */
  private lay(points: Vec3[], contact: Contact, wrap: number, weight: number): (Vec3 | undefined)[] {
    const node = this.contactNode;
    const tail = this.strand.lengths.slice(node);
    const wound = coil(contact, tail, this.strand.radii[node], wrap);
    const free = tail.map((_, i) => vec3.sub(points[node + i + 1], points[node + i]));
    vec3.lerp(points[node], contact.point as Vec3, weight, points[node]);
    tail.forEach((length, i) => {
      const along = vec3.normalize(vec3.sub(wound.points[i + 1], wound.points[i]));
      const mixed = vec3.lerp(vec3.normalize(free[i]), along, weight);
      vec3.addScaled(points[node + i], vec3.normalize(mixed), length, points[node + i + 1]);
    });
    return this.strand.bones.map((_, i) => {
      if (i >= node) return wrap > 0 ? wound.inwards[i - node] : undefined;
      return i >= node - TURN_AHEAD && weight > 0.5 ? [...contact.inward] : undefined;
    });
  }
}
