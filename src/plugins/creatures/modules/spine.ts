import { z } from 'zod';
import type { Ground } from '../creature/ground.ts';
import { saturate } from '../math/scalar.ts';
import { orientation, quat, UP, type Vec3, vec3, yawDirection, yawOf, yawRotation } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import type { Rig } from '../rig/rig.ts';
import type { RootMotion } from './gait.ts';
import { placeBone } from './strand.ts';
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
  /** 走多快时摆满，米/秒。 */
  fullSpeed: z.number().positive(),
  /** 通道：绷直几成、从中间断开多远、沿着路往前探多少米。 */
  stiff: z.string(),
  gap: z.string(),
  slide: z.string(),
});

export type SpineConfig = z.output<typeof spineSchema>;

/** 一节身体带着的小腿跟着这一节走，不跟着整只怪的中心。 */
export interface Carrier extends RootMotion {
  position: Vec3;
  velocity: Vec3;
  /** 这一节离地够近，腿才踩得着。 */
  grounded: boolean;
}

/** 离走路的高度多远以内算踩得着，米。 */
const LEG_REACH = 0.12;

export interface SpineMotion extends RootMotion {
  readonly mode: 'walk' | 'leap' | 'attached';
}

export class Spine {
  readonly config: SpineConfig;
  readonly carriers = new Map<number, Carrier>();
  /** 两头换过来了：骨架的 back 在前面走。 */
  flipped = false;
  private readonly trail = new Trail();
  private readonly middle: number;
  private readonly channels: Readonly<Record<'stiff' | 'gap' | 'slide', number>>;
  private readonly chains: Readonly<Record<'front' | 'back', readonly number[]>>;
  /** 静止时各节点从前到后离前端多远。 */
  private readonly stations: readonly number[];
  private readonly half: number;
  private travelled = 0;

  constructor(config: SpineConfig, rig: Rig) {
    const { skeleton, channels } = rig;
    this.config = config;
    this.middle = skeleton.indexOf(config.middle);
    this.channels = {
      stiff: channels.indexOf(config.stiff),
      gap: channels.indexOf(config.gap),
      slide: channels.indexOf(config.slide),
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
    this.trail.reset(this.lead(root), back, this.length + 1);
  }

  /** 两头互换：原来的尾巴尖成了带路的。返回新的头在哪、朝哪。 */
  reverse(): { position: Vec3; yaw: number } {
    this.flipped = !this.flipped;
    this.trail.reverse(this.length);
    const head = this.trail.sample(0);
    const direction = vec3.sub(head, this.trail.sample(0.3));
    return { position: head, yaw: yawOf(direction) };
  }

  /** 沿着走过的路把中间那节摆好，返回两头各节该有的走向。 */
  place(
    pose: Pose,
    root: SpineMotion,
    values: ArrayLike<number>,
    ground: Ground,
    dt: number,
  ): Readonly<Record<'front' | 'back', Vec3[]>> {
    this.travelled += vec3.length(root.velocity as Vec3) * dt;
    this.trail.push(this.lead(root));
    const joints = this.sampleJoints(values);
    const front = joints[this.half - 1];
    const back = joints[this.half];
    const center = vec3.midpoint(front, back);
    vec3.copy([center[0], ground.project(center).position[1], center[2]], pose.originPosition);
    pose.originRotation.splice(0, 4, ...yawRotation(yawOf(vec3.sub(front, back))));
    pose.updateWorld();
    placeBone(pose, this.middle, center);
    const parent = pose.skeleton.parents[this.middle];
    const facing = orientation(UP, vec3.sub(front, back));
    const outer = parent < 0 ? pose.originRotation : pose.worldRotation[parent];
    quat.mul(quat.conjugate(outer), facing, pose.rotation[this.middle]);
    pose.updateWorld();
    this.carry(joints, ground, dt);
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

  /** 带路的一头此刻该在的位置：走着时左右摆，波就留在走过的路上，自己从头传到尾。 */
  private lead(root: SpineMotion): Vec3 {
    if (root.mode !== 'walk') return [...root.position];
    const speed = vec3.length(root.velocity as Vec3);
    const swing = saturate(speed / this.config.fullSpeed) * this.config.wave.amplitude;
    const phase = (2 * Math.PI * this.travelled) / this.config.wave.length;
    const forward = yawDirection(yawOf(speed > 0.05 ? root.velocity : forwardOf(root)));
    const aside = vec3.cross(UP as Vec3, forward);
    const point = vec3.addScaled(root.position as Vec3, aside, swing * Math.sin(phase));
    point[1] += this.config.height;
    return point;
  }

  /** 各节点的位置，按骨架从 front 梢到 back 梢排。 */
  private sampleJoints(values: ArrayLike<number>): Vec3[] {
    const slide = values[this.channels.slide];
    const gap = values[this.channels.gap] / 2;
    const count = this.stations.length;
    const points = this.stations.map((_, i) => {
      const station = this.flipped ? this.length - this.stations[i] : this.stations[i];
      const front = station < this.length / 2;
      return this.trail.sample(station - slide + (front ? -gap : gap));
    });
    const stiff = saturate(values[this.channels.stiff]);
    if (stiff > 0) {
      const center = vec3.midpoint(points[this.half - 1], points[this.half]);
      const along = vec3.normalize(vec3.sub(points[0], points[count - 1]));
      points.forEach((point, i) => {
        const straight = vec3.addScaled(center, along, this.length / 2 - this.stations[i]);
        vec3.lerp(point, straight, stiff, point);
      });
    }
    return points;
  }

  private directions(points: readonly Vec3[]): Vec3[] {
    return points.slice(1).map((point, i) => vec3.normalize(vec3.sub(point, points[i])));
  }

  /** 每一节在地上的投影和速度，给小腿找落脚点用。 */
  private carry(joints: readonly Vec3[], ground: Ground, dt: number): void {
    const { front, back } = this.chains;
    const entries: [number, Vec3, Vec3][] = [[this.middle, joints[this.half - 1], joints[this.half]]];
    for (let i = 0; i + 1 < front.length; i++) {
      entries.push([front[i], joints[this.half - 2 - i], joints[this.half - 1 - i]]);
      entries.push([back[i], joints[this.half + i], joints[this.half + 1 + i]]);
    }
    for (const [bone, ahead, behind] of entries) {
      const carrier = this.carriers.get(bone)!;
      const center = vec3.lerp(ahead, behind, 0.5);
      const floor = ground.project(center).position[1];
      const height = center[1] - floor;
      const position = [center[0], floor, center[2]];
      const moved = vec3.scale(vec3.sub(position, carrier.position), 1 / dt);
      // 换头、出场时位置会跳，那一步的速度不算数。
      const valid = carrier.grounded && vec3.length(moved) < 20;
      vec3.lerp(carrier.velocity, valid ? moved : [0, 0, 0], 0.3, carrier.velocity);
      vec3.copy(position, carrier.position);
      (carrier.rotation as number[]).splice(0, 4, ...yawRotation(yawOf(vec3.sub(ahead, behind))));
      carrier.grounded = Math.abs(height - this.config.height) < LEG_REACH;
    }
  }
}

function forwardOf({ rotation }: RootMotion): Vec3 {
  return vec3.transformQuat([0, 0, 1], rotation as number[]);
}
