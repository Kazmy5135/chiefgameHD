import { z } from 'zod';
import type { Strike } from '../combat/strikes.ts';
import { isSheltered, type Surroundings, type Target } from '../creature/surroundings.ts';
import { clamp, follow } from '../math/scalar.ts';
import { horizontalDistance, type Vec3, vec3, yawDirection } from '../math/vector.ts';

/** 一起命中才生效的定身：within 秒内挨满 hits 下这种攻击，就 seconds 秒走不动。 */
const snare = z.strictObject({
  hits: z.int().positive(),
  within: z.number().positive(),
  seconds: z.number().positive(),
});

export const hunterDummySchema = z.strictObject({
  health: z.number().positive().default(100),
  walk: z.number().positive().default(3),
  run: z.number().positive().default(4.8),
  radius: z.number().positive().default(0.35),
  height: z.number().positive().default(1.8),
  /** 自动走位时绕着出生点走多大的圈，米。 */
  roam: z.number().positive().default(4),
  /** 自动走位走几秒、停几秒；真猎手开火时也会站住。 */
  pace: z.tuple([z.number().positive(), z.number().min(0)]).default([4, 2.5]),
  /** 雨前多少秒开始往屋檐跑。 */
  caution: z.number().min(0).default(4),
  /** 攻击种类到定身规则。 */
  snares: z.record(z.string(), snare).default({ pin: { hits: 3, within: 0.3, seconds: 1.5 } }),
});

export type HunterDummyConfig = z.output<typeof hunterDummySchema>;

/** 人在控制：世界坐标里想往哪走，长度 0–1。 */
export interface HunterInput {
  readonly x: number;
  readonly z: number;
  readonly run: boolean;
}

/** 脚下跟上想要的速度有多快，1/秒。 */
const RESPONSE = 9;
/** 被推开后减速，米/秒²。 */
const FRICTION = 8;
const GRAVITY = 9.8;
/** 自动走位绕一圈的角速度，弧度/秒。 */
const ROAM_RATE = 0.35;

/**
 * 占位猎手：一根会走的柱子，没有模型和正式操作前，给怪物当靶子。
 * 可以由人控制，没有输入就自己绕圈，下雨前会往屋檐跑。
 */
export class HunterDummy implements Target {
  readonly id: string;
  readonly radius: number;
  readonly height: number;
  readonly position: Vec3;
  readonly velocity: Vec3 = [0, 0, 0];
  health: number;
  private readonly config: HunterDummyConfig;
  private readonly home: Vec3;
  private angle = 0;
  private clock = 0;
  private snaredUntil = 0;
  /** 每种定身攻击最近几下是什么时候挨的。 */
  private readonly snareHits = new Map<string, number[]>();

  constructor(id: string, config: HunterDummyConfig, position: Readonly<Vec3>) {
    this.id = id;
    this.config = config;
    this.radius = config.radius;
    this.height = config.height;
    this.health = config.health;
    this.position = [...position];
    this.home = [...position];
  }

  /** 被定在原地。 */
  get snared(): boolean {
    return this.clock < this.snaredUntil;
  }

  /** heldAt 是被抓着时的位置，此时自己动不了。 */
  update(
    world: Surroundings,
    input: HunterInput | undefined,
    heldAt: Readonly<Vec3> | undefined,
    dt: number,
  ): void {
    this.clock += dt;
    const floor = world.ground.project(this.position).position[1];
    if (heldAt) {
      const grip = [heldAt[0], Math.max(floor, heldAt[1] - this.height / 2), heldAt[2]];
      vec3.zero(this.velocity);
      vec3.lerp(this.position, grip, follow(20, dt), this.position);
      return;
    }
    const wish = this.snared ? [0, 0, 0] : input ? this.steer(input) : this.roam(world, dt);
    if (this.position[1] > floor + 1e-3) this.velocity[1] -= GRAVITY * dt;
    else this.walk(wish, dt);
    vec3.addScaled(this.position, this.velocity, dt, this.position);
    if (this.position[1] <= floor || this.velocity[1] === 0) {
      this.position[1] = floor;
      this.velocity[1] = 0;
    }
  }

  receive({ kind, damage, push }: Pick<Strike, 'kind' | 'damage' | 'push'>): void {
    this.countSnare(kind);
    this.health = Math.max(0, this.health - damage);
    vec3.add(this.velocity, push, this.velocity);
    if (push[1] > 0) this.position[1] += 1e-2;
  }

  private countSnare(kind: string): void {
    const rule = this.config.snares[kind];
    if (!rule) return;
    const recent = (this.snareHits.get(kind) ?? []).filter((time) => this.clock - time <= rule.within);
    recent.push(this.clock);
    this.snareHits.set(kind, recent);
    if (recent.length >= rule.hits) this.snaredUntil = this.clock + rule.seconds;
  }

  /** 被撞飞的余速靠摩擦慢慢停，正常走动立刻跟手。 */
  private walk(wish: Readonly<Vec3>, dt: number): void {
    const speed = Math.hypot(this.velocity[0], this.velocity[2]);
    if (speed > this.config.run * 1.1) {
      vec3.scale(this.velocity, Math.max(0, 1 - (FRICTION * dt) / speed), this.velocity);
    } else {
      vec3.lerp(this.velocity, wish as Vec3, follow(RESPONSE, dt), this.velocity);
    }
    this.velocity[1] = Math.max(0, this.velocity[1]);
  }

  private steer({ x, z: depth, run }: HunterInput): Vec3 {
    const speed = run ? this.config.run : this.config.walk;
    return vec3.scale([x, 0, depth], speed / Math.max(1, Math.hypot(x, depth)));
  }

  private roam(world: Surroundings, dt: number): Vec3 {
    const hurry = world.rainIn < this.config.caution;
    if (hurry && isSheltered(world.shelters, this.position)) return [0, 0, 0];
    const [walking, standing] = this.config.pace;
    if (!hurry && this.clock % (walking + standing) > walking) return [0, 0, 0];
    const shelter = hurry ? this.nearestShelter(world) : undefined;
    this.angle += ROAM_RATE * dt;
    const goal = shelter ?? vec3.addScaled(this.home, yawDirection(this.angle), this.config.roam);
    const offset = vec3.sub(goal, this.position);
    offset[1] = 0;
    const distance = Math.max(vec3.length(offset), 1e-6);
    const speed = Math.min(hurry ? this.config.run : this.config.walk, distance * 2);
    return vec3.scale(offset, speed / distance);
  }

  private nearestShelter({ shelters }: Surroundings): Vec3 | undefined {
    const points = shelters.map(({ min, max }) => [
      clamp(this.position[0], min[0] + 0.5, max[0] - 0.5),
      0,
      clamp(this.position[2], min[2] + 0.5, max[2] - 0.5),
    ]);
    const distances = points.map((point) => horizontalDistance(point, this.position));
    return points[distances.indexOf(Math.min(...distances))];
  }
}
