import { z } from 'zod';
import type { Ground } from '../creature/ground.ts';
import type { Wall } from '../creature/holds.ts';
import { DEGREES, follow, lerp, moveTowards, saturate } from '../math/scalar.ts';
import { orientation, quat, UP, type Vec3, vec3, yawDirection, yawOf, yawRotation } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import type { Rig } from '../rig/rig.ts';
import { easeCorners, placeAt } from './curve.ts';
import type { RootMotion } from './gait.ts';
import { placeBone } from './placeBone.ts';
import { boneNames } from './tentacleSchema.ts';
import { Trail } from './trail.ts';

/** 管身：中间一节，两头各一条触腕。头走过哪，后面每一节都从哪走过；两头可以互换。 */
export const spineSchema = z.strictObject({
  middle: z.string(),
  /** 两头的触腕名，也是骨头、通道、特效名的前缀；换头时把两套名字对调。 */
  front: z.string(),
  back: z.string(),
  /** 走路时身体轴心离地多高，米。 */
  height: z.number().positive(),
  wave: z.strictObject({ length: z.number().positive(), amplitude: z.number().min(0) }),
  /** 相邻两节最多拐多少度；头急转弯时后面的切着角过，不照着直角折。 */
  maxBend: z.number().positive().default(35),
  /** 走多快时摆满，米/秒。 */
  fullSpeed: z.number().positive(),
  /** 通道：绷直几成、从中间断开多远、沿着路往前探多少米。 */
  stiff: z.string(),
  gap: z.string(),
  slide: z.string(),
  /** 整条比平常高多少米：拧直了倒在地上时是负的。 */
  lift: z.string(),
});

export type SpineConfig = z.output<typeof spineSchema>;

/** 一节身体带着的小腿跟着这一节走，不跟着整只怪的中心。 */
export interface Carrier extends RootMotion {
  position: Vec3;
  velocity: Vec3;
  /** 这一节离地够近，腿才踩得着。 */
  grounded: boolean;
}

/** 头抬到走路的高度有多快，米/秒；左右摆起来有多快，1/秒。 */
const SETTLE_RATE = 1.2;
const SWING_RATE = 5;
/** 盘进圈里时，进口处的错位在后面多长一截里摊掉，米。 */
const JOIN = 0.5;
/** 掉头时路叠在一起，该落在哪会突然变；每一节最多比头快几成、再多挪几米/秒，超过的分几步走完。 */
const CATCH_UP = 1.4;
const CATCH_UP_BASE = 2;
/** 差得比这还远就是被挪到别处了，不追，米。 */
const MOVED = 2;
/** 离走路的高度多远以内算踩得着，米。 */
const LEG_REACH = 0.12;

/** 盘在别人身上：sample 给出那一圈上离头多远处在哪，wound 是盘进去多长了。 */
export interface Wound {
  readonly wound: number;
  sample(distance: number): Vec3;
}

export interface SpineMotion extends RootMotion {
  readonly mode: 'walk' | 'leap' | 'attached';
  readonly winding?: Wound | undefined;
}

export class Spine {
  readonly config: SpineConfig;
  readonly carriers = new Map<number, Carrier>();
  /** 两头换过来了：骨架的 back 在前面走。 */
  flipped = false;
  private readonly trail = new Trail();
  private readonly middle: number;
  private readonly channels: Readonly<Record<'stiff' | 'gap' | 'slide' | 'lift', number>>;
  private readonly chains: Readonly<Record<'front' | 'back', readonly number[]>>;
  /** 静止时各节点从前到后离前端多远。 */
  private readonly stations: readonly number[];
  private readonly half: number;
  private readonly radius: number;
  private readonly middleLength: number;
  private travelled = 0;
  /** 上一步各节点在哪，从带路的一头往后。 */
  private laid: Vec3[] = [];
  /** 盘上去那一刻身后的路。 */
  private approach: Trail | undefined;
  /** 走路的样子摆出几成：离地高度、左右摆。跳起来、钻洞、掉头时慢慢收放，头不会跳一下。 */
  private height = 0;
  private swing = 0;
  private fresh = true;

  constructor(config: SpineConfig, rig: Rig) {
    const { skeleton, channels } = rig;
    this.config = config;
    this.middle = skeleton.indexOf(config.middle);
    this.channels = {
      stiff: channels.indexOf(config.stiff),
      gap: channels.indexOf(config.gap),
      slide: channels.indexOf(config.slide),
      lift: channels.indexOf(config.lift),
    };
    const nodes = (id: string): number[] => {
      const tentacle = rig.tentacles.get(id);
      if (!tentacle) throw new Error(`管身的一头 ${id} 要写在 tentacles 里`);
      return [...boneNames(tentacle), `${tentacle.bones}_tip`].map((name) => skeleton.indexOf(name));
    };
    this.chains = { front: nodes(config.front), back: nodes(config.back) };
    const order = [...[...this.chains.front].reverse(), ...this.chains.back];
    const at = order.map((bone) => skeleton.bindPosition[bone][2]);
    this.stations = at.map((z) => at[0] - z);
    this.half = this.chains.front.length;
    [this.radius] = rig.tentacles.get(config.front)!.radius;
    this.middleLength = this.stations[this.half] - this.stations[this.half - 1];
    for (const bone of [this.middle, ...this.chains.front, ...this.chains.back]) {
      this.carriers.set(bone, {
        position: [0, 0, 0],
        velocity: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        yawRate: 0,
        grounded: false,
      });
    }
  }

  get length(): number {
    return this.stations.at(-1)!;
  }

  reset(root: SpineMotion): void {
    const back = vec3.negate(yawDirection(yawOf(forwardOf(root))));
    this.height = root.mode === 'walk' ? this.config.height : 0;
    this.swing = 0;
    this.trail.reset(this.lead(root), back, this.length + 1);
    this.fresh = true;
    this.laid = [];
  }

  /** 两头互换：原来的尾巴尖成了带路的。返回新的头在哪、朝哪。 */
  reverse(): { position: Vec3; yaw: number } {
    this.flipped = !this.flipped;
    this.laid.reverse();
    this.trail.relayAlong(this.laid);
    this.swing = 0;
    const head = this.trail.sample(0);
    const direction = vec3.sub(head, this.trail.sample(0.3));
    return { position: head, yaw: yawOf(direction) };
  }

  /** 沿着走过的路把中间那节摆好，返回两头各节该有的走向。 */
  place(
    pose: Pose,
    root: SpineMotion,
    values: ArrayLike<number>,
    { ground, walls }: { readonly ground: Ground; readonly walls: readonly Wall[] },
    dt: number,
  ): Readonly<Record<'front' | 'back', Vec3[]>> {
    this.travelled += vec3.length(root.velocity as Vec3) * dt;
    this.settle(root, dt);
    this.follow(root);
    const joints = this.sampleJoints(values, vec3.length(root.velocity as Vec3), walls, dt);
    const front = joints[this.half - 1];
    const back = joints[this.half];
    // 从中间断开时，中间那节跟着后半截。
    const middle = vec3.normalize(vec3.sub(front, back));
    const center = vec3.addScaled(back, middle, this.middleLength / 2);
    vec3.copy([center[0], ground.project(center).position[1], center[2]], pose.originPosition);
    pose.originRotation.splice(0, 4, ...yawRotation(yawOf(vec3.sub(front, back))));
    pose.updateWorld();
    placeBone(pose, this.middle, center);
    const parent = pose.skeleton.parents[this.middle];
    const facing = orientation(UP, vec3.sub(front, back));
    const outer = parent < 0 ? pose.originRotation : pose.worldRotation[parent];
    quat.mul(quat.conjugate(outer), facing, pose.rotation[this.middle]);
    pose.updateWorld();
    placeBone(pose, this.chains.front[0], front);
    placeBone(pose, this.chains.back[0], back);
    if (this.fresh) {
      const ends = {
        [this.config.front]: joints.slice(0, this.half).reverse(),
        [this.config.back]: joints.slice(this.half),
      };
      this.carry((id) => ends[id], ground, dt);
      this.fresh = false;
    }
    return {
      front: this.directions([...joints.slice(0, this.half)].reverse()),
      back: this.directions(joints.slice(this.half)),
    };
  }

  /** 骨骼、通道、触腕的名字在另一头对应的那个。 */
  counterpart(name: string): string {
    const { front, back } = this.config;
    if (name.startsWith(front)) return back + name.slice(front.length);
    return name.startsWith(back) ? front + name.slice(back.length) : name;
  }

  /** 平时头往前走，路跟着长；盘在别人身上时圈会跟着宿主动，路每一步都重新铺。 */
  private follow(root: SpineMotion): void {
    const { winding } = root;
    if (root.mode !== 'attached' || !winding) {
      this.approach = undefined;
      this.trail.push(this.lead(root));
      return;
    }
    // 还没盘进来的一截顺着来时的路，只在进口处接上。
    this.approach ??= this.trail.copy();
    const { approach } = this;
    const entry = vec3.sub(winding.sample(winding.wound), approach.sample(0));
    this.trail.relay((distance) => {
      const outside = distance - winding.wound;
      if (outside <= 0) return winding.sample(distance);
      return vec3.addScaled(approach.sample(outside), entry, Math.exp(-outside / JOIN));
    });
  }

  /** 带路的一头此刻该在的位置：走着时左右摆，波就留在走过的路上，自己从头传到尾。 */
  private lead(root: SpineMotion): Vec3 {
    const phase = (2 * Math.PI * this.travelled) / this.config.wave.length;
    const forward = yawDirection(yawOf(forwardOf(root)));
    const aside = vec3.cross(UP as Vec3, forward);
    const point = vec3.addScaled(root.position as Vec3, aside, this.swing * Math.sin(phase));
    point[1] += this.height;
    return point;
  }

  private settle({ mode, velocity }: SpineMotion, dt: number): void {
    const walking = mode === 'walk';
    const effort = walking ? saturate(vec3.length(velocity as Vec3) / this.config.fullSpeed) : 0;
    this.height = moveTowards(this.height, walking ? this.config.height : 0, SETTLE_RATE * dt);
    this.swing = lerp(this.swing, effort * this.config.wave.amplitude, follow(SWING_RATE, dt));
  }

  /** 各节点的位置，按骨架从 front 梢到 back 梢排。 */
  private sampleJoints(values: ArrayLike<number>, speed: number, walls: readonly Wall[], dt: number): Vec3[] {
    const gap = Math.max(0, values[this.channels.gap]);
    // 从带路的一头往后摆；断开的那一节长出一段。
    const links = this.stations.slice(1).map((station, i) => station - this.stations[i]);
    if (this.flipped) links.reverse();
    const broken = this.flipped ? links.length - this.half : this.half - 1;
    links[broken] += gap;
    const points = this.trail.follow(-values[this.channels.slide] - gap / 2, links);
    easeCorners(points, links, this.config.maxBend * DEGREES);
    this.catchUp(points, links, walls, (speed * CATCH_UP + CATCH_UP_BASE) * dt);
    if (this.flipped) points.reverse();
    const count = points.length;
    const stiff = saturate(values[this.channels.stiff]);
    if (stiff > 0) {
      const center = vec3.midpoint(points[this.half - 1], points[this.half]);
      const along = vec3.normalize(vec3.sub(points[0], points[count - 1]));
      points.forEach((point, i) => {
        const straight = vec3.addScaled(center, along, this.length / 2 - this.stations[i]);
        vec3.lerp(point, straight, stiff, point);
      });
    }
    for (const point of points) point[1] += values[this.channels.lift];
    return points;
  }

  /** 每个节点一步最多挪 most，再推到墙外，长度从头往后重新量。 */
  private catchUp(
    points: readonly Vec3[],
    links: readonly number[],
    walls: readonly Wall[],
    most: number,
  ): void {
    const { laid } = this;
    points.forEach((point, i) => {
      if (i === 0 || !laid[i]) return;
      const away = vec3.distance(laid[i], point);
      if (away > most && away < MOVED) vec3.lerp(laid[i], point, most / away, point);
      for (const wall of walls) wall.clear(point, this.radius);
      placeAt(points[i - 1], point, links[i - 1]);
    });
    this.laid = points.map((point) => [...point]);
  }

  private directions(points: readonly Vec3[]): Vec3[] {
    return points.slice(1).map((point, i) => vec3.normalize(vec3.sub(point, points[i])));
  }

  /** 每一节在地上的投影和速度，给小腿找落脚点用。ends 给出一头各节点此刻的位置，从根到梢。 */
  carry(ends: (tentacle: string) => readonly Readonly<Vec3>[], ground: Ground, dt: number): void {
    const front = ends(this.config.front);
    const back = ends(this.config.back);
    // 断开以后中间那节跟着后半截，前端不能再从前半截量。
    const joint = vec3.sub(front[0] as Vec3, back[0] as Vec3);
    const tail = vec3.addScaled(back[0] as Vec3, vec3.normalize(joint), this.middleLength);
    const entries: [number, Readonly<Vec3>, Readonly<Vec3>][] = [[this.middle, tail, back[0]]];
    for (let i = 0; i + 1 < front.length; i++) entries.push([this.chains.front[i], front[i + 1], front[i]]);
    for (let i = 0; i + 1 < back.length; i++) entries.push([this.chains.back[i], back[i], back[i + 1]]);
    for (const [bone, ahead, behind] of entries) {
      const carrier = this.carriers.get(bone)!;
      const center = vec3.lerp(ahead as Vec3, behind as Vec3, 0.5);
      const floor = ground.project(center).position[1];
      const height = center[1] - floor;
      const position = [center[0], floor, center[2]];
      const moved = vec3.scale(vec3.sub(position, carrier.position), 1 / dt);
      // 换头、出场时位置会跳，那一步的速度不算数。
      const valid = carrier.grounded && vec3.length(moved) < 20;
      vec3.lerp(carrier.velocity, valid ? moved : [0, 0, 0], 0.3, carrier.velocity);
      vec3.copy(position, carrier.position);
      (carrier.rotation as number[]).splice(
        0,
        4,
        ...yawRotation(yawOf(vec3.sub(ahead as Vec3, behind as Vec3))),
      );
      carrier.grounded = Math.abs(height - this.config.height) < LEG_REACH;
    }
  }
}

function forwardOf({ rotation }: RootMotion): Vec3 {
  return vec3.transformQuat([0, 0, 1], rotation as number[]);
}
