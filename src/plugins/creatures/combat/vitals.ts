import { triple } from '#engine';
import { z } from 'zod';
import type { Rig } from '../rig/rig.ts';
import { rotate, type Vec3, vec3 } from '../math/vector.ts';
import { withRightSide } from '../rig/mirror.ts';
import type { Pose } from '../rig/pose.ts';

/** 能挨打的球。打中哪个，伤害乘哪个的倍率。 */
const hurtbox = z.strictObject({
  bone: z.string(),
  offset: triple.default([0, 0, 0]),
  radius: z.number().positive(),
  multiplier: z.number().min(0),
  /** 打它疼但不要命：伤害照算、能逼它松手，只是不扣总血。 */
  vital: z.boolean().default(true),
  /** 弱点：某个通道的绝对值不小于 min 时露出来，改用这里的倍率。 */
  exposed: z.strictObject({ channel: z.string(), min: z.number(), multiplier: z.number() }).optional(),
});

export const vitalsSchema = z.strictObject({
  health: z.number().positive(),
  /** 韧性：挨打扣，扣光就破防；过一阵自己涨回来。 */
  poise: z.number().positive(),
  poiseRecovery: z.number().min(0),
  /** 部位名到球；带 `_l` 的自动生成右侧。 */
  hurtboxes: z.record(z.string(), hurtbox),
});

export type VitalsConfig = z.output<typeof vitalsSchema>;

type Hurtbox = z.output<typeof hurtbox> & {
  readonly part: string;
  readonly index: number;
  readonly channel: number | undefined;
};

/** 打到怪物身上的一下。 */
export interface IncomingHit {
  /** 命中点，世界坐标。 */
  readonly position: Readonly<Vec3>;
  /** 力的方向，世界坐标。 */
  readonly direction: Readonly<Vec3>;
  readonly damage: number;
  /** 冲击，扣韧性，也决定身体晃多大。 */
  readonly impact: number;
  /** 种类，如 bullet、hook、cryo；行为里用信号 `hit:hook` 接。 */
  readonly kind: string;
}

export interface HitOutcome {
  readonly part: string;
  readonly damage: number;
  readonly broken: boolean;
  readonly killed: boolean;
}

export class Vitals {
  health: number;
  poise: number;
  private readonly config: VitalsConfig;
  private readonly boxes: readonly Hurtbox[];

  constructor(config: VitalsConfig, rig: Rig) {
    this.config = config;
    this.health = config.health;
    this.poise = config.poise;
    this.boxes = [...withRightSide(config.hurtboxes)].map(([part, box]) => ({
      ...box,
      part,
      index: rig.skeleton.indexOf(box.bone),
      channel: box.exposed && rig.channels.indexOf(box.exposed.channel),
    }));
    if (this.boxes.length === 0) throw new Error('至少要有一个能挨打的部位');
  }

  /** 剩余血量比例。 */
  get fraction(): number {
    return this.health / this.config.health;
  }

  recover(dt: number): void {
    this.poise = Math.min(this.config.poise, this.poise + this.config.poiseRecovery * dt);
  }

  /** 不经过部位的伤害：沸雨、灼烧。 */
  drain(amount: number): boolean {
    const alive = this.health > 0;
    this.health = Math.max(0, this.health - amount);
    return alive && this.health === 0;
  }

  receive(hit: IncomingHit, pose: Pose, values: ArrayLike<number>): HitOutcome {
    const { part, multiplier, exposed, channel, vital } = this.nearest(hit.position, pose);
    const open = exposed && channel !== undefined && Math.abs(values[channel]) >= exposed.min;
    const damage = hit.damage * (open ? exposed.multiplier : multiplier);
    const steady = this.poise > 0;
    this.poise -= hit.impact;
    const broken = steady && this.poise <= 0;
    if (broken) this.poise = this.config.poise;
    return { part, damage, broken, killed: this.drain(vital ? damage : 0) };
  }

  /** 各部位的球，世界坐标；瞄准和调试用。 */
  spheres(pose: Pose): { part: string; position: Vec3; radius: number }[] {
    return this.boxes.map((box) => ({
      part: box.part,
      position: vec3.add(pose.worldPosition[box.index], rotate(box.offset, pose.worldRotation[box.index])),
      radius: box.radius,
    }));
  }

  /** 大球会把小球整个包住，所以比的是离球心多远占半径的几成，小部位才打得中。 */
  private nearest(position: Readonly<Vec3>, pose: Pose): Hurtbox {
    const depths = this.spheres(pose).map(
      (sphere) => vec3.distance(position as Vec3, sphere.position) / sphere.radius,
    );
    return this.boxes[depths.indexOf(Math.min(...depths))];
  }
}
