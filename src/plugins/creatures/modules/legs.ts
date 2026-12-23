import type { Random } from '#engine';
import type { Ground } from '../creature/ground.ts';
import { keepOut } from '../creature/obstacles.ts';
import { SmoothNoise } from '../dynamics/noise.ts';
import { Limb } from '../ik/limb.ts';
import { follow, lerp, moveTowards } from '../math/scalar.ts';
import { FORWARD, rotate, unrotate, type Vec3, vec3 } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import type { Rig } from '../rig/rig.ts';
import { type Foot, type Footfall, type Footing, FOOT, Gait, type RootMotion, type Terrain } from './gait.ts';
import type { GaitConfig } from './gaitSchema.ts';
import { LayDown } from './layDown.ts';
import type { Carrier } from './spine.ts';

interface Leg {
  readonly limb: Limb;
  /** 悬着的时候搭在地上。 */
  readonly limp: LayDown;
  readonly foot: Foot;
  /** 静止时脚朝外的水平方向，模型空间。 */
  readonly outward: Vec3;
  readonly noise: readonly [SmoothNoise, SmoothNoise, SmoothNoise];
  readonly channels: Readonly<Record<'grip' | 'out' | 'up' | 'along' | 'curl' | 'flail', number>>;
  /** 悬空时脚相对身体的位置，模型空间。 */
  readonly hanging: Vec3;
  /** 上一步脚实际在哪，世界坐标。 */
  readonly reached: Vec3;
  /** 悬着的脚从台面上往腿根收了几成。 */
  drawnIn: number;
  readonly bodyBone: number;
  readonly carrier: Carrier | undefined;
}

/** 悬空的脚跟上动作给的位置有多快，1/秒。 */
const HANG_RATE = 14;
/** 乱蹬时每秒换几次方向。 */
const FLAIL_FREQUENCY = 5;

/** 摊在地上的腿最多伸到全长的几成，留一点弯。 */
const SPLAY = 0.95;

/** 腿够不着时拽身体的轮数和每轮拽回误差的几成。 */
const YIELD_ROUNDS = 6;
const YIELD_SHARE = 0.7;
/** 差得比这还多的脚不去拽身体，直接松开重迈；不然一脚落空，整个身子会被扯过去，米。 */
const YIELD_LIMIT = 0.12;
/** 踩着的脚把身体往下拽了这么多，就算腿伸直了，米。 */
const STRAINED = 0.03;
/** 身体被拽开后自己回去有多快，1/秒。 */
const YIELD_RELEASE = 6;
/** 身体为迁就脚最多横着落后、往下沉脚到中心距离的几成；再多就让脚松开重踩，不然跑快了一只脚能把身体按在原地。 */
const YIELD_FAR = 0.5;
const YIELD_LOW = 0.2;
/** 迈着的脚够不着时，试几次能提多高。 */
const RAISE_ROUNDS = 3;
/** 试的时候从上一步的高度往回让这么多，米。 */
const GIVE = 0.06;
/** 腿根至少比台面高这么多，悬着的脚才摊得上去，米；不然往腿根收几成。 */
const OVERHANG = 0.3;
const INWARD = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9] as const;
/** 收得多快，每秒几成：先贴着台面滑到边，再落下去，不是一下闪过台角。 */
const DRAW_RATE = 6;
/** 再低也留着伸得出去这么远，占全长的比例。 */
const LOW_REACH = 0.6;
/** 离腿根正下方不到腿长的几成，就算在正下方。 */
const BENEATH = 0.4;
/** 腿最多伸到全长的几成；再直，膝盖就锁死了，解会乱跳。 */
const STRETCH = 0.985;
/** 差到这么多还够不着，就松脚重新踩，米。 */
const LET_GO = 0.012;

/** 全部的腿：抓地时听步态的，离地时听动作的，最后都用 IK 落到骨骼上。 */
export class Legs {
  readonly gait: Gait;
  private readonly legs: readonly Leg[];
  private readonly spread: number;
  private readonly lock: number;
  private readonly carried: boolean;
  /** 踩着地的脚把身体拽离动作位置多少，世界坐标。身体让脚，脚不让身体，所以不会打滑。 */
  private readonly drawn: Vec3 = [0, 0, 0];

  /** carriers 是各自带着腿走的身体节段；不给就整只怪一起走。 */
  constructor(rig: Rig, config: GaitConfig, random: Random, carriers?: ReadonlyMap<number, Carrier>) {
    const { skeleton, channels } = rig;
    const limbs = [...rig.legs].map(([id, leg]) => {
      const type = rig.legTypes[leg.type];
      if (!type) throw new Error(`腿 ${id} 用了没定义的类型 ${leg.type}`);
      const limb = new Limb(skeleton, leg, type);
      const carrier = carriers?.get(skeleton.parents[limb.swivelBone]);
      const [x, y, z] = skeleton.bindPosition[skeleton.parents[limb.swivelBone]];
      const rest = carrier ? vec3.sub(limb.restFoot, [x, y, z]) : limb.restFoot;
      return { id, phase: leg.phase, limb, carrier, rest };
    });
    this.spread = channels.indexOf('stance.spread');
    this.lock = channels.indexOf('stance.lock');
    this.gait = new Gait(
      limbs.map(({ id, phase, rest, carrier }) => ({ id, phase, rest, carrier })),
      config,
      random.fork(),
    );
    this.carried = carriers !== undefined;
    this.legs = limbs.map(({ id, limb, carrier, rest }, i) => {
      const [x, , z] = rest;
      const length = Math.hypot(x, z) || 1;
      const channel = (name: string): number => channels.indexOf(`${id}.${name}`);
      return {
        limb,
        limp: new LayDown(limb.joints, [limb.footBone], 0, skeleton),
        carrier,
        foot: this.gait.feet[i],
        outward: [x / length, 0, z / length],
        noise: [new SmoothNoise(random), new SmoothNoise(random), new SmoothNoise(random)],
        channels: {
          grip: channel('grip'),
          out: channel('out'),
          up: channel('up'),
          along: channel('along'),
          curl: channel('curl'),
          flail: channel('flail'),
        },
        hanging: [...limb.restFoot],
        reached: [...limb.restFoot],
        drawnIn: 0,
        bodyBone: skeleton.parents[limb.swivelBone],
      };
    });
  }

  /** 身体该跟着脚站多高；一长串身体每一节自己找地面，没有这一说。 */
  footing(root: RootMotion, values: ArrayLike<number>, ground: Ground, dt: number): Footing | undefined {
    return this.carried ? undefined : this.gait.footing(root, values[this.spread], ground, dt);
  }

  reset(root: RootMotion, values: ArrayLike<number>, ground: Ground): void {
    this.gait.reset(root, values[this.spread], ground);
    vec3.zero(this.drawn);
    for (const { foot, limb, channels, hanging, reached } of this.legs) {
      foot.airborne = values[channels.grip] <= 0.5;
      limb.reset();
      vec3.copy(limb.restFoot, hanging);
      vec3.copy(limb.restFoot, reached);
    }
  }

  /** 决定每只脚这一步在哪。返回这一步落地的脚。pose 用上一步的。 */
  step(pose: Pose, values: ArrayLike<number>, root: RootMotion, terrain: Terrain, dt: number): Footfall[] {
    for (const leg of this.legs) {
      const gripping = values[leg.channels.grip] > 0.5 && (leg.carrier?.grounded ?? true);
      if (gripping && leg.foot.airborne) this.gait.land(leg.foot);
      if (!gripping) this.lift(leg, pose);
    }
    return this.gait.update(root, values[this.spread], terrain, dt, values[this.lock] > 0.5);
  }

  /** 身体姿态定了之后，让每条腿够到脚的位置。返回踩地的脚最多差多少，米。 */
  solve(pose: Pose, values: ArrayLike<number>, terrain: Terrain, dt: number): number {
    const locked = values[this.lock] > 0.5;
    for (const { limb } of this.legs) limb.beginStep();
    this.yieldBody(pose, locked ? Infinity : YIELD_LIMIT, dt);
    this.gait.strained = this.drawn[1] < -STRAINED;
    let worst = 0;
    for (const leg of this.legs) {
      const { foot, limb } = leg;
      if (foot.airborne) this.hang(leg, pose, values, terrain, dt);
      const error = this.place(leg, pose, values, terrain.ground);
      const stuck = locked && !foot.swing;
      if (foot.airborne || (error > LET_GO && !stuck)) {
        // 以实际够到的位置为准，再落地时从那里出发，不会跳。
        vec3.copy(pose.worldPosition[limb.footBone], foot.position);
        if (!foot.airborne && !foot.swing) this.gait.release(foot);
      } else if (!foot.swing) worst = Math.max(worst, error);
      vec3.copy(pose.worldPosition[limb.footBone], leg.reached);
    }
    // 解腿只更新腿自己的骨头，挂在腿上的拳头、铲子、眼睛在这里跟上。
    pose.updateWorld();
    return worst;
  }

  /** 弯这条腿，去够它的脚该在的地方。返回差多少米。 */
  private place(leg: Leg, pose: Pose, values: ArrayLike<number>, ground: Ground): number {
    const { foot, limb } = leg;
    const curl = foot.airborne ? values[leg.channels.curl] : 0;
    const error = foot.swing ? raise(leg, pose) : limb.solve(pose, foot.position, curl);
    leg.limp.apply(pose, ground, foot.airborne);
    return error;
  }

  /** 各条腿的关节角度，度；测试和调试用。 */
  jointAngles(): number[][] {
    return this.legs.map(({ limb }) => limb.jointAngles);
  }

  /** 踩地的脚够不着时，身体往那边让一点。 */
  private yieldBody(pose: Pose, limit: number, dt: number): void {
    vec3.scale(this.drawn, 1 - follow(YIELD_RELEASE, dt), this.drawn);
    this.shiftBody(pose, this.drawn);
    for (let round = 0; round < YIELD_ROUNDS; round++) {
      const pull = this.solvePlanted(pose, limit);
      if (vec3.length(pull) < 1e-4) return;
      vec3.scale(pull, YIELD_SHARE, pull);
      const before = [...this.drawn] as Vec3;
      vec3.add(this.drawn, pull, this.drawn);
      if (limit < Infinity) hold(this.drawn, this.gait.radius);
      this.shiftBody(pose, vec3.sub(this.drawn, before));
    }
  }

  /** 够不着的脚合起来想把身体往哪拽：每个方向取最使劲的那只脚。 */
  private solvePlanted(pose: Pose, limit: number): Vec3 {
    const least: Vec3 = [0, 0, 0];
    const most: Vec3 = [0, 0, 0];
    for (const { foot, limb } of this.legs) {
      if (foot.airborne || foot.swing) continue;
      limb.solve(pose, foot.position);
      const gap = vec3.sub(foot.position, pose.worldPosition[limb.footBone]);
      if (vec3.length(gap) > limit) continue;
      vec3.min(least, gap, least);
      vec3.max(most, gap, most);
    }
    return vec3.add(least, most);
  }

  private shiftBody(pose: Pose, offset: Readonly<Vec3>): void {
    // 一长串身体没有哪一节能替全身让步，够不着的脚自己松开重踩。
    if (this.legs.length === 0 || this.carried) return;
    const body = this.legs[0].bodyBone;
    const parent = pose.skeleton.parents[body];
    const rotation = parent < 0 ? pose.originRotation : pose.worldRotation[parent];
    vec3.add(pose.shift[body], unrotate(offset, rotation), pose.shift[body]);
    pose.updateWorld();
  }

  private lift(leg: Leg, pose: Pose): void {
    if (leg.foot.airborne) return;
    leg.foot.airborne = true;
    leg.foot.swing = undefined;
    const body = leg.bodyBone;
    const offset = vec3.sub(leg.foot.position, pose.worldPosition[body]);
    vec3.add(
      unrotate(offset, pose.worldRotation[body]),
      pose.skeleton.bindPosition[body] as Vec3,
      leg.hanging,
    );
  }

  private hang(
    leg: Leg,
    pose: Pose,
    values: ArrayLike<number>,
    { ground, solids }: Terrain,
    dt: number,
  ): void {
    const { channels, limb, outward, hanging, noise, bodyBone } = leg;
    const flail = values[channels.flail];
    const goal = [...limb.restFoot];
    vec3.addScaled(goal, outward, values[channels.out] + flail * noise[0].advance(dt, FLAIL_FREQUENCY), goal);
    vec3.addScaled(
      goal,
      FORWARD as Vec3,
      values[channels.along] + flail * noise[1].advance(dt, FLAIL_FREQUENCY),
      goal,
    );
    goal[1] += values[channels.up] + flail * noise[2].advance(dt, FLAIL_FREQUENCY);
    vec3.lerp(hanging, goal, follow(HANG_RATE, dt), hanging);
    const offset = vec3.sub(hanging, pose.skeleton.bindPosition[bodyBone] as Vec3);
    const world = rotate(offset, pose.worldRotation[bodyBone]);
    vec3.add(world, pose.worldPosition[bodyBone], leg.foot.position);
    keepOut(leg.foot.position, FOOT, solids);
    // 照身子站的高度找地面，脚低了也看得见旁边的台面。
    const heightAt = ([x, y, z]: Readonly<Vec3>): number =>
      ground.project([x, Math.max(y, pose.originPosition[1]), z]).position[1];
    const root = pose.worldPosition[limb.swivelBone];
    leg.drawnIn = moveTowards(leg.drawnIn, drawnIn(leg.foot.position, root, heightAt), DRAW_RATE * dt);
    if (leg.drawnIn > 0) {
      const [x, , z] = vec3.lerp(leg.foot.position, root as Vec3, leg.drawnIn);
      vec3.copy(
        [x, Math.max(leg.foot.position[1], heightAt([x, leg.foot.position[1], z])), z],
        leg.foot.position,
      );
    } else if (pose.worldPosition[bodyBone][1] > heightAt(leg.foot.position)) {
      splay(
        leg.foot.position,
        root,
        limb.length * SPLAY,
        rotate(outward, pose.worldRotation[bodyBone]),
        heightAt,
      );
    }
  }
}

/**
 * 迈着的脚。一步够不着那么高就先到能到的高度，也不往旁边歪：旁边多半是台沿。
 * 返回差多少米。
 */
function raise({ foot, limb, reached: [lastX, last, lastZ] }: Leg, pose: Pose): number {
  const { from, to } = foot.swing ?? { from: foot.position, to: foot.position };
  const reached = pose.worldPosition[limb.footBone];
  const goal = within(foot.position, pose.worldPosition[limb.swivelBone], limb.reach);
  // 从上一步的高度试起，身体在动，退回去一点；不比起脚、落脚的地方更低，不然会一点点沉到地里。
  const low = Math.max(last + Math.sign(last - goal[1]) * GIVE, Math.min(from[1], to[1]));
  // 够不着就先停在上一步那儿；还不行，说明腿转不到那个方向，就在转得到的地方提。
  if (!climb(limb, goal, low, pose) && !climb(limb, [lastX, goal[1], lastZ], low, pose)) {
    climb(limb, [reached[0], goal[1], reached[2]], low, pose);
  }
  foot.short = foot.position[1] - reached[1];
  return vec3.distance(reached, foot.position);
}

/** 从 low 往 goal 的高度试，停在不歪的最高处。连 low 都歪了就是够不着，返回 false。 */
function climb(limb: Limb, [x, y, z]: Vec3, low: number, pose: Pose): boolean {
  const reached = pose.worldPosition[limb.footBone];
  let { bend } = limb;
  const reach = (share: number): boolean => {
    limb.bend = bend;
    limb.solve(pose, [x, lerp(low, y, share), z]);
    return Math.hypot(reached[0] - x, reached[2] - z) < LET_GO;
  };
  if (reach(1)) return true;
  let [near, far] = [0, 1];
  for (let round = 0; round < RAISE_ROUNDS; round++) {
    const share = (near + far) / 2;
    if (reach(share)) {
      near = share;
      ({ bend } = limb);
    } else far = share;
  }
  return reach(near);
}

/** 身体让开得太多就收回来；radius 是脚到中心的距离。 */
function hold(drawn: Vec3, radius: number): void {
  const share = Math.min(1, (radius * YIELD_FAR) / Math.max(Math.hypot(drawn[0], drawn[2]), 1e-6));
  drawn[0] *= share;
  drawn[1] = Math.max(drawn[1], -radius * YIELD_LOW);
  drawn[2] *= share;
}

/** 太远的点水平往里收，收到腿伸得到的地方；太低的提到腿伸得到的高度。 */
function within(point: Readonly<Vec3>, root: Readonly<Vec3>, reach: number): Vec3 {
  const [x, z] = [point[0] - root[0], point[2] - root[2]];
  const limit = reach * SPLAY;
  const flat = Math.sqrt(Math.max(0, limit ** 2 - (point[1] - root[1]) ** 2));
  const share = Math.min(1, Math.max(flat, limit * LOW_REACH) / Math.max(Math.hypot(x, z), 1e-6));
  const drop = Math.sqrt(Math.max(0, (reach * STRETCH) ** 2 - (x * share) ** 2 - (z * share) ** 2));
  return [root[0] + x * share, Math.max(point[1], root[1] - drop), root[2] + z * share];
}

/** 台面比腿根还高，脚摊不上去：要往腿根这边收几成，才在台沿外面。 */
function drawnIn(
  foot: Readonly<Vec3>,
  root: Readonly<Vec3>,
  heightAt: (point: Readonly<Vec3>) => number,
): number {
  const clear = (share: number): boolean => {
    const [x, , z] = vec3.lerp(foot as Vec3, root as Vec3, share);
    return heightAt([x, foot[1], z]) + OVERHANG <= root[1];
  };
  return INWARD.find(clear) ?? 0;
}

/** 身体塌下去时，悬着的脚摊在地上：往下伸的改成往外伸，不插进地里，也不伸到旁边更高的台面底下；离腿根最多 limit。 */
function splay(
  foot: Vec3,
  root: Readonly<Vec3>,
  limit: number,
  outward: Readonly<Vec3>,
  heightAt: (point: Readonly<Vec3>) => number,
): void {
  const floor = heightAt(foot);
  const away = vec3.distance(root as Vec3, foot);
  const reach = Math.min(limit, away);
  if (foot[1] >= floor) {
    // 够不着的点，腿会伸直了指过去，梢反而低到地里。
    vec3.lerp(root as Vec3, foot, reach / Math.max(away, 1e-6), foot);
    return;
  }
  // 差不多就在腿根正下方时，偏一点点就换一边，会扫过半圈；这时照腿本来朝外的方向摊。
  const beneath = Math.max(0, BENEATH * limit - Math.hypot(foot[0] - root[0], foot[2] - root[2]));
  const [x, z] = [foot[0] - root[0] + outward[0] * beneath, foot[2] - root[2] + outward[2] * beneath];
  const flat = Math.hypot(x, z);
  const spread = Math.sqrt(Math.max(0, reach ** 2 - (root[1] - floor) ** 2));
  foot[1] = floor;
  if (flat < 1e-4) return;
  const spreadBy = (share: number): Vec3 => {
    const scale = lerp(spread, flat, share) / flat;
    return [root[0] + x * scale, floor, root[2] + z * scale];
  };
  const share = INWARD.find((value) => heightAt(spreadBy(value)) <= floor + 1e-3) ?? 1;
  vec3.copy(spreadBy(share), foot);
}
