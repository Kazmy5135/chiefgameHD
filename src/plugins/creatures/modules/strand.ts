import type { Ground } from '../creature/ground.ts';
import type { Wall } from '../creature/holds.ts';
import type { Box } from '../creature/surroundings.ts';
import { clamp, DEGREES, lerp, moveTowards, wrapAngle } from '../math/scalar.ts';
import { quat, type Quat, rotate, unrotate, type Vec3, vec3 } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import type { Skeleton } from '../rig/skeleton.ts';
import { bridge, perpendicular, withinCone } from './curve.ts';
import { bounce, type Bump, pushOut, withdraw } from './collide.ts';
import { veer } from './veer.ts';

/** 成对的值是「根 → 梢」，中间按节插值。 */
export type Taper = readonly [root: number, tip: number];

export interface StrandTuning {
  /** 回到目标形状的快慢，赫兹。梢比根低，梢就慢半拍。 */
  readonly stiffness: Taper;
  /** 1 不过冲；0.3 左右甩到头会荡回来两下。 */
  readonly damping: number;
  /** 空气和水的阻力，1/秒。 */
  readonly drag: number;
  /** 每节相对上一节最多弯多少度；第一个数管根部那节。 */
  readonly maxBend: Taper;
  /** 每节绕自己最多拧多少度；不写就不拧。 */
  readonly maxTwist?: number;
  /** 粗细（半径），米；贴地和缠绕都按它留出距离。 */
  readonly radius: Taper;
  /** 腹面朝哪，静止姿态的模型轴。缠东西时把这一面转过去。 */
  readonly belly: Readonly<Vec3>;
}

export interface StrandStep {
  /** 0 有力气，1 完全瘫软：只剩重力和惯性。 */
  readonly limp: number;
  /** 硬度的倍数，不写是 1。 */
  readonly tense?: number;
  readonly gravity: number;
  /** 每节长度的倍数，链环套紧时小于 1。 */
  readonly stretch: number;
  /** 不许插进去的地面。 */
  readonly ground?: Ground;
  /** 会撞上的盒子，只对两头都不连着的一截有用。 */
  readonly solids?: readonly Box[];
  /** 不许插进去的墙。 */
  readonly walls?: readonly Wall[];
  /** 正随着惯性荡：离墙老远就得开始拐。使着劲的动作自己避过墙了，不用为墙收着。 */
  readonly adrift?: boolean;
  /** 从这一节到梢钉死在目标形状上；不写就没有。 */
  readonly pinned?: number;
  /** 各节腹面该朝的世界方向；没写的顺着上一节。 */
  readonly bellies?: readonly (Readonly<Vec3> | undefined)[];
}

/** 长度修正反作用到上一节的比例；1 最准但会抖。 */
const REACTION = 0.9;
/** 钉住的一头和根部之间来回修几遍。 */
const PIN_ROUNDS = 5;
/** 钉住的节点一步最多挪多远，米。 */
const PIN_STEP = 0.1;
/** 掰关节和钉梢部轮流做几遍。 */
const SETTLE_ROUNDS = 6;
/** 每节一步最多转多少：撞到地面时朝向会突然对折，要摊到几步里。 */
const MAX_TURN = 14 * DEGREES;
/** 压在地上、刚贴上墙时关节最多比平时多弯几成。 */
const BEND_SLACK = 1.3;
/** 瘫软时还剩多少硬度，赫兹：肉总归有一点弹性。 */
const LIMP_STIFFNESS = 0.12;
/** 离地多近算碰着，米。 */
const CONTACT = 0.01;
/** 贴着墙时每步被蹭掉几成速度。 */
const WALL_GRIP = 0.25;
/** 掉在地上还在抽动的一截，自己弹起来最快多快，米/秒。 */
const FLOP = 0.8;
/** 每步拧多少度。 */
const TWIST_STEP = 1.5;
/** 多出来的拧每步放掉多少。 */
const UNWIND = 6 * DEGREES;

/**
 * 一条有惯性的节点链：触腕、颈链、管身、尾巴都是它。
 * 每一步先让各节点带着速度去追目标形状，再从根到梢把长度和弯曲定死，最后写回骨骼。
 */
export class Strand {
  readonly bones: readonly number[];
  readonly points: readonly Vec3[];
  readonly lengths: readonly number[];
  /** 各节的半径，按节点。 */
  readonly radii: readonly number[];
  private readonly tuning: StrandTuning;
  private readonly tipBone: number;
  /** 各节在自己骨头坐标里指向下一节的向量。 */
  private readonly links: readonly Vec3[];
  private readonly bellies: readonly Vec3[];
  private readonly omegas: readonly number[];
  /** 每节相对上一节最多弯多少，弧度。 */
  readonly bends: readonly number[];
  private readonly previous: Vec3[];
  private readonly goalBefore: Vec3[];
  private readonly twists: Float64Array;
  /** 第一节此刻的中立方向。 */
  private root: Vec3 | undefined;
  /** 各节上一步在父骨头坐标里的朝向，不含为了贴合拧的那点。 */
  private swings: (Quat | undefined)[] = [];
  /** 这一步撞墙撞得最深的一处。 */
  private bump: Bump | undefined;
  /** 掉下来的一截自己记着朝向：跟原来的父骨头已经没关系了，不能再从它推。 */
  private looseRotation: Quat | undefined;

  constructor(skeleton: Skeleton, bones: readonly number[], tipBone: number, tuning: StrandTuning) {
    this.bones = bones;
    this.tipBone = tipBone;
    this.tuning = tuning;
    const chain = [...bones, tipBone];
    this.links = bones.map((bone, i) => {
      if (skeleton.parents[chain[i + 1]] !== bone) {
        throw new Error(`${skeleton.names[chain[i + 1]]} 要直接接在 ${skeleton.names[bone]} 下面`);
      }
      return [...skeleton.offset[chain[i + 1]]];
    });
    this.lengths = this.links.map((link) => vec3.length(link));
    const share = (i: number, count: number): number => (count > 1 ? i / (count - 1) : 0);
    this.radii = chain.map((_, i) => lerp(...tuning.radius, share(i, chain.length)));
    this.omegas = chain.map((_, i) => 2 * Math.PI * lerp(...tuning.stiffness, share(i, chain.length)));
    this.bends = bones.map((_, i) => lerp(...tuning.maxBend, share(i, bones.length)) * DEGREES);
    this.bellies = this.links.map((link) => perpendicular(tuning.belly, vec3.normalize(link)));
    this.points = chain.map(() => [0, 0, 0]);
    this.previous = chain.map(() => [0, 0, 0]);
    this.goalBefore = chain.map(() => [0, 0, 0]);
    this.twists = new Float64Array(bones.length);
  }

  /** 放到目标形状上，不留速度。 */
  reset(shape: readonly Readonly<Vec3>[]): void {
    this.swings = [];
    this.root = undefined;
    shape.forEach((point, i) => {
      for (const list of [this.points, this.previous, this.goalBefore]) vec3.copy(point as Vec3, list[i]);
    });
  }

  /** 从第 node 个节点断开，返回还连着的和掉下来的，都带着原来的速度。 */
  split(skeleton: Skeleton, node: number): [Strand, Strand] {
    const near = new Strand(skeleton, this.bones.slice(0, node), this.bones[node], this.tuning);
    const far = new Strand(skeleton, this.bones.slice(node), this.tipBone, this.tuning);
    for (const [part, start] of [[near, 0] as const, [far, node] as const]) {
      part.points.forEach((_, i) => {
        vec3.copy(this.points[start + i], part.points[i]);
        vec3.copy(this.previous[start + i], part.previous[i]);
        vec3.copy(this.points[start + i], part.goalBefore[i]);
      });
    }
    return [near, far];
  }

  /**
   * shape 是动作想要的形状，第一个点就是根部此刻的位置。
   * wantedRoot 是第一节的中立方向；不写表示根部自由，掉在地上的断腕就是这样。
   */
  update(
    shape: readonly Readonly<Vec3>[],
    wantedRoot: Readonly<Vec3> | undefined,
    step: StrandStep,
    dt: number,
  ): void {
    const fixed = wantedRoot !== undefined;
    // 松手、换抓点时中立方向会突变，直接用的话腕根会被夹角限制一帧掰过去。
    const rootDirection = wantedRoot && withinCone(this.root ?? wantedRoot, wantedRoot as Vec3, MAX_TURN);
    this.root = rootDirection;
    const before = this.points.slice(1).map((point, i) => vec3.normalize(vec3.sub(point, this.points[i])));
    const [start, startBefore] = [this.points, this.previous].map(centroid);
    if (fixed) vec3.copy(shape[0] as Vec3, this.points[0]);
    for (let i = fixed ? 1 : 0; i < this.points.length; i++) this.integrate(i, shape[i], step, dt);
    const { pinned } = step;
    if (pinned !== undefined && fixed) this.pin(shape, pinned, before, step);
    this.constrain(rootDirection, before, step);
    if (!rootDirection) {
      this.settleFree(start, startBefore, step, dt);
      withdraw(this.points, this.previous, this.radii, step.solids);
    }
    if (pinned === undefined || !rootDirection) return;
    // 从根往梢定关节时会把钉住的一头带偏，来回修几遍，最后一遍以钉住的为准。
    for (let round = 0; round < SETTLE_ROUNDS; round++) {
      this.straighten(rootDirection, pinned, step.stretch);
      this.pin(shape, pinned, before, step);
      if (round < SETTLE_ROUNDS - 1) this.approach(pinned, step.stretch);
    }
    this.ease(before, step.stretch);
  }

  /** 把骨骼摆到各节点上。loose 时第一根骨头也一起挪过去。 */
  write(pose: Pose, { stretch, bellies }: StrandStep, loose = false): void {
    if (loose) placeBone(pose, this.bones[0], this.points[0]);
    this.bones.forEach((bone, i) => {
      const parent = pose.skeleton.parents[bone];
      const parentRotation = parent < 0 ? pose.originRotation : pose.worldRotation[parent];
      const along = vec3.sub(this.points[i + 1], this.points[i]);
      const free = loose && i === 0 ? this.tumble(along, pose.worldRotation[bone]) : undefined;
      const swing = free
        ? quat.mul(quat.conjugate(parentRotation), free)
        : this.swing(i, vec3.normalize(unrotate(along, parentRotation)));
      this.updateTwist(i, quat.mul(parentRotation, swing), vec3.normalize(along), bellies?.[i]);
      const twist = quat.fromAxisAngle(vec3.normalize(this.links[i]), this.twists[i]);
      quat.mul(swing, twist, pose.rotation[bone]);
      const next = this.bones[i + 1] ?? this.tipBone;
      vec3.scale(this.links[i], stretch - 1, pose.shift[next]);
      pose.updateBone(bone);
      pose.updateBone(next);
    });
  }

  /**
   * 这一节在父骨头坐标里转到 along。方向接近静止时的正反面时，最短的转法会突然换一边，
   * 所以从上一步接着转，和最短转法差的那点拧每步放掉一些。
   */
  private swing(i: number, along: Readonly<Vec3>): Quat {
    const shortest = shortestTurn(this.links[i], along);
    const before = this.swings[i];
    if (before) {
      const carried = quat.mul(shortestTurn(rotate(this.links[i], before), along), before);
      const [x, y, z, w] = quat.mul(shortest, quat.conjugate(carried));
      const roll = wrapAngle(2 * Math.atan2(vec3.dot([x, y, z], along as Vec3), w));
      const eased = quat.fromAxisAngle(along, clamp(roll, -UNWIND, UNWIND));
      quat.normalize(quat.mul(eased, carried), shortest);
    }
    this.swings[i] = shortest;
    return [...shortest] as Quat;
  }

  /** 从上一步的朝向转最少的角度到新方向，翻过去也不会突然拧半圈。 */
  private tumble(along: Readonly<Vec3>, start: Readonly<Quat>): Quat {
    const before = this.looseRotation ?? ([...start] as Quat);
    const turn = shortestTurn(rotate(this.links[0], before), along);
    this.looseRotation = quat.normalize(quat.mul(turn, before));
    return this.looseRotation;
  }

  /** 隐式弹簧：刚度多大都不会发散。 */
  private integrate(
    i: number,
    goal: Readonly<Vec3>,
    { limp, gravity, tense = 1 }: StrandStep,
    dt: number,
  ): void {
    const point = this.points[i];
    const omega = lerp(this.omegas[i] * tense, LIMP_STIFFNESS * 2 * Math.PI, limp);
    const friction = 2 * this.tuning.damping * omega;
    const keep = Math.exp(-this.tuning.drag * dt);
    const scale = 1 / (1 + friction * dt + omega * omega * dt * dt);
    for (let axis = 0; axis < 3; axis++) {
      const velocity = ((point[axis] - this.previous[i][axis]) / dt) * keep;
      const goalVelocity = (goal[axis] - this.goalBefore[i][axis]) / dt;
      const pull = omega * omega * (goal[axis] - point[axis]) + friction * goalVelocity;
      const fall = axis === 1 ? gravity : 0;
      this.previous[i][axis] = point[axis];
      this.goalBefore[i][axis] = goal[axis];
      point[axis] += (velocity + (pull - fall) * dt) * scale * dt;
    }
  }

  /** 梢部钉在目标上，中间的节点来回拉，直到两头都接得上。 */
  private pin(
    shape: readonly Readonly<Vec3>[],
    from: number,
    last: readonly Vec3[],
    { stretch, walls }: StrandStep,
  ): void {
    const gap = vec3.sub(shape[from] as Vec3, this.points[from]);
    const distance = vec3.length(gap);
    // 差得远就分几步收过去，不会一下弹到位。
    const share = distance > PIN_STEP ? PIN_STEP / distance : 1;
    vec3.addScaled(this.points[from], gap, share, this.points[from]);
    const clear = (point: Vec3, i: number): void => this.clearWalls(point, i, walls);
    bridge(this.points, this.lengths, from, { rounds: PIN_ROUNDS, stretch, clear });
    let before = from > 0 && vec3.normalize(vec3.sub(this.points[from], this.points[from - 1]));
    for (let i = from; i < this.lengths.length; i++) {
      // 梢部一节节倒向表面，朝向差得再多也不会一步翻过去，也不会对折。
      const next = vec3.add(this.points[i], vec3.sub(shape[i + 1] as Vec3, shape[i] as Vec3));
      this.clearWalls(next, i + 1, walls);
      const turned = withinCone(last[i], vec3.normalize(vec3.sub(next, this.points[i])), MAX_TURN);
      const direction = before ? withinCone(before, turned, this.bends[i] * BEND_SLACK) : turned;
      vec3.addScaled(this.points[i], direction, this.lengths[i] * stretch, this.points[i + 1]);
      before = direction;
    }
  }

  /** 把钉住点之前过弯的关节掰回范围里。 */
  private straighten(rootDirection: Readonly<Vec3>, end: number, stretch: number): void {
    let before = rootDirection;
    for (let i = 0; i < end; i++) {
      const from = this.points[i];
      const direction = withinCone(before, vec3.normalize(vec3.sub(this.points[i + 1], from)), this.bends[i]);
      vec3.addScaled(from, direction, this.lengths[i] * stretch, this.points[i + 1]);
      before = direction;
    }
  }

  /** 哪一节一步转得太多就摊到后面几步；平时都在限度内，这一遍什么也不改。 */
  private ease(last: readonly Vec3[], stretch: number): void {
    const directions = last.map((before, i) =>
      withinCone(before, vec3.normalize(vec3.sub(this.points[i + 1], this.points[i])), MAX_TURN),
    );
    directions.forEach((direction, i) => {
      vec3.addScaled(this.points[i], direction, this.lengths[i] * stretch, this.points[i + 1]);
    });
  }

  /** 反过来从钉住的一头往根掰：贴上去的那一节朝哪，前面几节就要顺着弯过来。 */
  private approach(end: number, stretch: number): void {
    if (end + 1 >= this.points.length) return;
    let after = vec3.normalize(vec3.sub(this.points[end + 1], this.points[end]));
    for (let i = end - 1; i > 0; i--) {
      const along = vec3.normalize(vec3.sub(this.points[i + 1], this.points[i]));
      after = withinCone(after, along, this.bends[i + 1]);
      vec3.addScaled(this.points[i + 1], after, -this.lengths[i] * stretch, this.points[i]);
    }
  }

  /**
   * 两头都不连着时，自己怎么卷都推不动自己：整条的重心只走抛物线，
   * 碰着地时最多借力弹一下、滑一点。
   */
  private settleFree(from: Readonly<Vec3>, before: Readonly<Vec3>, step: StrandStep, dt: number): void {
    const { ground, gravity } = step;
    const travel = vec3.scale(vec3.sub(from as Vec3, before as Vec3), Math.exp(-this.tuning.drag * dt));
    if (this.bump) bounce(travel, this.bump);
    travel[1] -= gravity * dt * dt;
    const touching = this.points.some(
      (point, i) => ground && point[1] < ground.project(point).position[1] + this.radii[i] + CONTACT,
    );
    if (touching) {
      // 地面托着的那头不动、别处接着往下倒，所以重心不还原，只封顶。
      const moved = vec3.sub(centroid(this.points), from as Vec3);
      const slide = Math.max(Math.hypot(travel[0], travel[2]), FLOP * dt);
      const goal = [
        clamp(moved[0], -slide, slide),
        Math.min(moved[1], FLOP * dt),
        clamp(moved[2], -slide, slide),
      ];
      recenter(this.points, vec3.add(from as Vec3, goal));
      return;
    }
    const goal = vec3.add(from as Vec3, travel);
    recenter(this.points, goal);
    recenter(this.previous, from);
  }

  /** 撞进盒子的节点推回表面，记下陷得最深的那一处。 */
  private collide(i: number, point: Vec3, solids: readonly Box[]): void {
    for (const box of solids) {
      const bump = pushOut(point, this.radii[i], box);
      if (!bump) continue;
      // 贴着墙往下蹭，不会一边陷一边攒速度。
      vec3.lerp(this.previous[i], point, WALL_GRIP, this.previous[i]);
      if (!this.bump || bump.depth > this.bump.depth) this.bump = bump;
    }
  }

  private constrain(
    rootDirection: Readonly<Vec3> | undefined,
    last: readonly Vec3[],
    { stretch, ground, solids, adrift, walls = [] }: StrandStep,
  ): void {
    let before = rootDirection;
    this.bump = undefined;
    if (!before && ground) this.clear(0, this.points[0], ground);
    if (!before && solids) this.collide(0, this.points[0], solids);
    this.lengths.forEach((length, i) => {
      const from = this.points[i];
      const wanted = vec3.normalize(vec3.sub(this.points[i + 1], from));
      const direction = before ? withinCone(before, wanted, this.bends[i]) : wanted;
      const settled = vec3.addScaled(from, direction, length * stretch);
      if (ground) this.clear(i + 1, settled, ground, { from, length: length * stretch });
      if (solids) this.collide(i + 1, settled, solids);
      const reach = { from, radius: this.radii[i + 1], turning: adrift ? length / this.bends[i] : 0 };
      const push = veer(settled, reach, walls);
      const reached = vec3.normalize(vec3.sub(settled, from));
      const turned = withinCone(last[i], reached, MAX_TURN);
      // 地面会把节点推得对折过来；关节的极限比不穿地更要紧。
      const kept = before ? withinCone(before, turned, this.bends[i] * BEND_SLACK) : turned;
      vec3.addScaled(from, kept, length * stretch, settled);
      if (before || i > 0) {
        // 拉直下一节的力要反作用到这一节上，不然整条链会凭空越甩越高。
        // 墙推的那一份由墙担着，不然上一节会被反推进墙里。
        const correction = vec3.sub(vec3.sub(settled, this.points[i + 1]), push);
        vec3.addScaled(this.previous[i], correction, REACTION, this.previous[i]);
      }
      vec3.copy(settled, this.points[i + 1]);
      before = vec3.normalize(vec3.sub(settled, from));
    });
  }

  /** 第 i 个节点推到墙外，留出自己的半径。 */
  clearWalls(point: Vec3, i: number, walls: readonly Wall[] = []): void {
    for (const wall of walls) wall.clear(point, this.radii[i]);
  }

  /** 顶出地面；有上一节时保持这一节的长度，多出来的往水平方向摊开。 */
  private clear(i: number, point: Vec3, ground: Ground, link?: { from: Vec3; length: number }): void {
    const floor = ground.project(point).position[1] + this.radii[i];
    if (point[1] >= floor) return;
    point[1] = floor;
    // 贴着地时有摩擦，不会像在冰上滑。
    vec3.lerp(this.previous[i], point, 0.25, this.previous[i]);
    if (!link) return;
    const flat = Math.hypot(point[0] - link.from[0], point[2] - link.from[2]);
    const wanted = Math.sqrt(Math.max(0, link.length ** 2 - (point[1] - link.from[1]) ** 2));
    if (flat < 1e-6 || wanted === 0) return;
    point[0] = link.from[0] + ((point[0] - link.from[0]) * wanted) / flat;
    point[2] = link.from[2] + ((point[2] - link.from[2]) * wanted) / flat;
  }

  private updateTwist(i: number, rotation: Quat, along: Vec3, goal: Readonly<Vec3> | undefined): void {
    let wanted = 0;
    if (goal) {
      const facing = rotate(this.bellies[i], rotation);
      const target = perpendicular(goal, along);
      wanted = Math.atan2(vec3.dot(along, vec3.cross(facing, target)), vec3.dot(facing, target));
      const limit = (this.tuning.maxTwist ?? 0) * DEGREES;
      wanted = clamp(wanted, -limit, limit);
    }
    this.twists[i] = moveTowards(this.twists[i], wanted, TWIST_STEP * DEGREES);
  }
}

function centroid(points: readonly Vec3[]): Vec3 {
  const sum = points.reduce((total, point) => vec3.add(total, point), [0, 0, 0]);
  return vec3.scale(sum, 1 / points.length);
}

/** 整条平移，让重心落在 goal。 */
function recenter(points: readonly Vec3[], goal: Readonly<Vec3>): void {
  const offset = vec3.sub(goal as Vec3, centroid(points));
  for (const point of points) vec3.add(point, offset, point);
}

/** 让骨头的世界位置正好在 point，父骨头不动。 */
export function placeBone(pose: Pose, bone: number, point: Readonly<Vec3>): void {
  const parent = pose.skeleton.parents[bone];
  const position = parent < 0 ? pose.originPosition : pose.worldPosition[parent];
  const rotation = parent < 0 ? pose.originRotation : pose.worldRotation[parent];
  const local = unrotate(vec3.sub(point as Vec3, position), rotation);
  vec3.sub(local, pose.skeleton.offset[bone], pose.shift[bone]);
  pose.updateBone(bone);
}

function shortestTurn(from: Readonly<Vec3>, to: Readonly<Vec3>): Quat {
  const a = vec3.normalize(from as Vec3);
  const b = vec3.normalize(to as Vec3);
  const cosine = vec3.dot(a, b);
  if (cosine < -0.999999) return quat.fromAxisAngle(perpendicular([0, 0, 1], a), Math.PI);
  const [x, y, z] = vec3.cross(a, b);
  return quat.normalize([x, y, z, 1 + cosine]);
}
