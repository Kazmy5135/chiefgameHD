import { triple } from '#engine';
import { z } from 'zod';
import { limbSchema, Limbs, type LimbState } from './limbs.ts';
import type { Rig } from '../rig/rig.ts';
import { rotate, unrotate, type Vec3, vec3 } from '../math/vector.ts';
import { withRightSide } from '../rig/mirror.ts';
import type { Pose } from '../rig/pose.ts';

/** 能挨打的球。打中哪个，伤害乘哪个的倍率。 */
const hurtbox = z.strictObject({
  /** 带 `*` 就是匹配到的每根骨头各一个球，一整条腕算一个部位。 */
  bone: z.string(),
  offset: triple.default([0, 0, 0]),
  radius: z.number().positive(),
  multiplier: z.number().min(0),
  /** 整个都是硬壳：打上去溅火星，不出血；弱点露出来时照弱点算。 */
  armored: z.boolean().default(false),
  /** 打它疼但不要命：伤害照算、能逼它松手，只是不扣总血。 */
  vital: z.boolean().default(true),
  /**
   * 一面披着甲：从 side 那一侧打进来（静止姿态的模型轴）改用这里的倍率。
   * bones 是披甲的那几节，不写就整条都是；腕尖没有甲。
   */
  plated: z
    .strictObject({
      side: triple,
      multiplier: z.number().min(0),
      bones: z.array(z.string()).min(1).optional(),
    })
    .optional(),
  /** 打它等于扯着这几条肢体，伤害算在头一条还没断的上；都断了才算打在自己身上。 */
  strains: z.array(z.string()).default([]),
  /** 弱点：某个通道的绝对值不小于 min 时露出来，改用这里的倍率。 */
  exposed: z
    .strictObject({
      channel: z.string(),
      min: z.number(),
      multiplier: z.number(),
      /** 没露出来时使不上劲：打上去发闷，好让人知道得等。 */
      guarded: z.boolean().default(false),
    })
    .optional(),
});

export const vitalsSchema = z.strictObject({
  health: z.number().positive(),
  /** 韧性：挨打扣，扣光就破防；过一阵自己涨回来。 */
  poise: z.number().positive(),
  poiseRecovery: z.number().min(0),
  /** 部位名到球；带 `_l` 的自动生成右侧。 */
  hurtboxes: z.record(z.string(), hurtbox),
  limbs: z.record(z.string(), limbSchema).default({}),
});

export type VitalsConfig = z.output<typeof vitalsSchema>;

type Hurtbox = z.output<typeof hurtbox> & {
  readonly part: string;
  readonly index: number;
  readonly channel: number | undefined;
  /** 甲朝哪，骨头自己的坐标；这一节没甲就没有。 */
  readonly plate: Readonly<Vec3> | undefined;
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
  /** 打在甲上了：溅火星，不出血。 */
  readonly plated: boolean;
  /** 打在露出来的弱点上。 */
  readonly weak: boolean;
  /** 打在还没露出来的弱点上，使不上劲。 */
  readonly guarded: boolean;
  readonly broken: boolean;
  readonly killed: boolean;
  /** 这一下让某条肢体松了手、快要断了，或当场断了。 */
  readonly limb: LimbState | undefined;
  /** 是哪条肢体；常常就是 part，也可能是它扯着的那条。 */
  readonly limbName: string | undefined;
}

export class Vitals {
  health: number;
  poise: number;
  /** 血最多打到剩几成，到了就打不下去；0 是打得死。 */
  floor = 0;
  readonly limbs: Limbs;
  private readonly config: VitalsConfig;
  private readonly boxes: readonly Hurtbox[];

  constructor(config: VitalsConfig, rig: Rig) {
    this.config = config;
    this.health = config.health;
    this.poise = config.poise;
    this.limbs = new Limbs(withRightSide(config.limbs));
    this.boxes = [...withRightSide(config.hurtboxes)].flatMap(([part, box]) =>
      rig.skeleton.match(box.bone).map((bone) => ({
        ...box,
        part,
        index: rig.skeleton.indexOf(bone),
        channel: box.exposed && rig.channels.indexOf(box.exposed.channel),
        plate: plateOf(box, bone, rig),
      })),
    );
    if (this.boxes.length === 0) throw new Error('至少要有一个能挨打的部位');
  }

  get healthMax(): number {
    return this.config.health;
  }

  /** 剩余血量比例。 */
  get fraction(): number {
    return this.health / this.healthMax;
  }

  /** 打到底线了，再打也不掉血。 */
  get isSpared(): boolean {
    return this.floor > 0 && this.fraction <= this.floor;
  }

  recover(dt: number): void {
    this.limbs.update(dt);
    this.poise = Math.min(this.config.poise, this.poise + this.config.poiseRecovery * dt);
  }

  /** 不经过部位的伤害：沸雨、灼烧。 */
  drain(amount: number): boolean {
    const alive = this.health > 0;
    const lowest = Math.min(this.health, this.floor * this.healthMax);
    this.health = Math.max(lowest, this.health - amount);
    return alive && this.health === 0;
  }

  receive(hit: IncomingHit, pose: Pose, values: ArrayLike<number>): HitOutcome {
    const box = this.nearest(hit.position, pose);
    const { part, vital, strains } = box;
    const weak = isOpen(box, values);
    const covered = isPlated(box, hit, pose);
    const surface = covered ? box.plated!.multiplier : box.multiplier;
    const damage = hit.damage * (weak ? box.exposed!.multiplier : surface);
    const plated = !weak && (covered || box.armored);
    const guarded = !weak && box.exposed?.guarded === true;
    const struck = { part, damage, plated, weak, guarded };
    const steady = this.poise > 0;
    this.poise -= hit.impact;
    const broken = steady && this.poise <= 0;
    if (broken) this.poise = this.config.poise;
    // 肢体有自己的血，砍腕不掉总血。
    const limbName = this.limbs.has(part)
      ? part
      : strains.find((name) => !['tearing', 'severed'].includes(this.limbs.state(name)));
    if (limbName !== undefined) {
      const limb = this.limbs.hurt(limbName, damage);
      return { ...struck, broken, killed: false, limb, limbName };
    }
    const killed = this.drain(vital ? damage : 0);
    return { ...struck, broken, killed, limb: undefined, limbName };
  }

  /** 各部位的球，世界坐标；瞄准和调试用。断掉的肢体不算。 */
  spheres(pose: Pose): { part: string; position: Vec3; radius: number }[] {
    return this.attached.map((box) => ({
      part: box.part,
      position: centerOf(box, pose),
      radius: box.radius,
    }));
  }

  /** 大球会把小球整个包住，所以比的是离球心多远占半径的几成，小部位才打得中。 */
  private nearest(position: Readonly<Vec3>, pose: Pose): Hurtbox {
    const depths = this.spheres(pose).map(
      (sphere) => vec3.distance(position as Vec3, sphere.position) / sphere.radius,
    );
    return this.attached[depths.indexOf(Math.min(...depths))];
  }

  /** 还长在身上的部位。断腕躺在头冠边上，不能替头冠挡锤子。 */
  private get attached(): readonly Hurtbox[] {
    return this.boxes.filter(({ part }) => this.limbs.state(part) !== 'severed');
  }
}

function isOpen({ exposed, channel }: Hurtbox, values: ArrayLike<number>): boolean {
  return exposed !== undefined && channel !== undefined && Math.abs(values[channel]) >= exposed.min;
}

function centerOf({ index, offset }: Hurtbox, pose: Pose): Vec3 {
  return vec3.add(pose.worldPosition[index], rotate(offset, pose.worldRotation[index]));
}

function plateOf({ plated }: z.output<typeof hurtbox>, bone: string, { skeleton }: Rig): Vec3 | undefined {
  if (!plated) return undefined;
  const covered = plated.bones?.some((pattern) => skeleton.match(pattern).includes(bone)) ?? true;
  return covered ? unrotate(plated.side, skeleton.bindRotation[skeleton.indexOf(bone)]) : undefined;
}

/** 离球心近到这个比例以内，看不出打在哪一面，改看是从哪边打来的。 */
const DEAD_CENTER = 0.15;

function isPlated(box: Hurtbox, hit: IncomingHit, pose: Pose): boolean {
  if (!box.plate) return false;
  const facing = rotate(box.plate, pose.worldRotation[box.index]);
  const offset = vec3.sub(hit.position as Vec3, centerOf(box, pose));
  const centered = vec3.length(offset) < box.radius * DEAD_CENTER;
  return vec3.dot(centered ? vec3.negate(hit.direction as Vec3) : offset, facing) > 0;
}
