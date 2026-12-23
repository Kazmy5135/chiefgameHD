import { type Entity, Name, type World } from '#engine';
import { Body, Creature } from '../../plugins/creatures/bridge/components.ts';
import { hitCreature, signalCreature } from '../../plugins/creatures/index.ts';
import type { Creature as Simulated } from '../../plugins/creatures/creature/creature.ts';
import { rotate } from '../../plugins/creatures/kit.ts';
import type { LevelConfig } from '../config/level.ts';
import {
  add,
  distance,
  dot,
  headingOf,
  normalize,
  planar,
  type ReadonlyVec3,
  scale,
  sub,
  type Vec3,
} from '../math.ts';

/** 离怪身子中心多近算躲在它底下，米。 */
const UNDERNEATH = 1.5;

export interface Ball {
  readonly position: Vec3;
  readonly radius: number;
}

/** 怪身上能打的一处。 */
export interface HurtSphere extends Ball {
  readonly part: string;
}

export interface Blow {
  readonly from: ReadonlyVec3;
  readonly sphere: HurtSphere;
  readonly damage: number;
  readonly impact: number;
  readonly kind: 'hammer' | 'smash' | 'hook';
}

/** 打中的结果。 */
interface Struck {
  readonly part: string;
  readonly damage: number;
  readonly plated: boolean;
  readonly weak: boolean;
  /** 打在还没露出来的弱点上。 */
  readonly guarded: boolean;
  readonly killed: boolean;
  /** 这一下让腕松了手，或者打断了。 */
  readonly limb: 'loose' | 'severed' | undefined;
}

/** 场上一只怪。玩法只通过它碰怪物插件，别处不直接读怪物的内部。 */
export class Foe {
  readonly entity: Entity;
  readonly kind: string;
  readonly config: LevelConfig['creatures'][string];
  private readonly world: World;
  private readonly boss: LevelConfig['boss'];
  private isPropped = false;

  constructor(world: World, entity: Entity, kind: string, level: LevelConfig) {
    this.world = world;
    this.entity = entity;
    this.kind = kind;
    this.boss = level.boss;
    const config = level.creatures[kind];
    if (!config) throw new Error(`关卡配置的 creatures 里没有 ${kind}（${world.get(entity, Name)}）`);
    this.config = config;
  }

  private get creature(): Simulated {
    return this.world.require(this.entity, Body).creature;
  }

  get position(): ReadonlyVec3 {
    return this.creature.mover.position as Vec3;
  }

  get state(): string {
    return this.creature.stateName;
  }

  get tags(): readonly string[] {
    return this.creature.tags;
  }

  get isDead(): boolean {
    return this.tags.includes('dead') || this.creature.vitals.health <= 0;
  }

  get isBoss(): boolean {
    return this.kind === this.boss.creature;
  }

  /** 按单人难度换算过的血：打掉多少就是人打出的伤害。 */
  get health(): { left: number; max: number } {
    const { health, healthMax } = this.creature.vitals;
    const { damageFactor } = this.config;
    return { left: health / damageFactor, max: healthMax / damageFactor };
  }

  /** 血最多打到剩几成；打到了就算它撑住了这一回。 */
  spare(share: number): boolean {
    const { vitals } = this.creature;
    vitals.floor = share;
    return vitals.isSpared;
  }

  get severedLimbs(): number {
    return this.creature.vitals.limbs.count('severed');
  }

  /** 正抓着这个人时，人该在哪。 */
  heldPosition(target: string): ReadonlyVec3 | undefined {
    const held = this.creature.held;
    return held?.target === target ? (held.position as Vec3) : undefined;
  }

  /** 头和身子占的地方，跟着骨头动。触手不算，它们到处甩。 */
  bulk(): Ball[] {
    const { pose } = this.creature;
    return this.config.bulk.map(({ bone, at, radius }) => {
      const index = pose.skeleton.indexOf(bone);
      const offset = rotate(at, pose.worldRotation[index]);
      return { position: add(pose.worldPosition[index] as Vec3, offset as Vec3), radius };
    });
  }

  spheres(): HurtSphere[] {
    return this.creature.vitals.spheres(this.creature.pose) as HurtSphere[];
  }

  sphereOf(part: string, near: ReadonlyVec3): HurtSphere | undefined {
    return nearest(
      this.spheres().filter((sphere) => sphere.part === part),
      near,
    );
  }

  /** 这一处现在打进去乘几：露着的弱点大，壳小。 */
  softness(part: string): number {
    const { definition, values } = this.creature;
    const boxes = definition.config.vitals.hurtboxes;
    // 配置只写左侧，右侧是镜像出来的
    const isMirrored = !(part in boxes);
    const mirrored = (name: string): string => (isMirrored ? name.replace('_l', '_r') : name);
    const box = boxes[isMirrored ? part.replace('_r', '_l') : part];
    if (!box?.exposed) return box?.multiplier ?? 1;
    const channel = definition.rig.channels.indexOf(mirrored(box.exposed.channel));
    return Math.abs(values[channel]) >= box.exposed.min ? box.exposed.multiplier : box.multiplier;
  }

  /** 打一下。伤害照单人难度放大，返回的伤害换算回人打出的。 */
  strike({ from, sphere, damage, impact, kind }: Blow): Struck {
    const factor = this.config.damageFactor;
    const direction = normalize(sub(sphere.position, from));
    // 命中点放在球心朝人的这一侧，够近，不会算到别的部位上
    const position = add(sphere.position, scale(direction, -sphere.radius * 0.2));
    const hit = { position, direction, damage: damage * factor, impact, kind };
    const outcome = hitCreature(this.world, this.entity, hit);
    const { part, plated, weak, guarded, killed, limb } = outcome;
    return {
      part,
      plated,
      weak,
      guarded,
      killed,
      damage: outcome.damage / factor,
      // 最后那一下打完它还绷一会儿才断，打的人当时就该知道断定了
      limb: limb === 'tearing' ? 'severed' : limb === 'whole' ? undefined : limb,
    };
  }

  /** 听见它自己发的信号。 */
  hear(signal: string): void {
    if (signal === this.boss.canopy.signal) this.isPropped = true;
  }

  /** 软着的时候它撑起身子，头冠底下空出来的一小块干地。 */
  get dryPatch(): { center: Vec3; radius: number } | undefined {
    if (!this.isBoss) return undefined;
    if (!this.tags.includes('exposed')) this.isPropped = false;
    if (!this.isPropped) return undefined;
    const { ahead, radius } = this.boss.canopy;
    return { center: add(this.position, scale(headingOf(this.creature.mover.yaw), ahead)), radius };
  }

  /** 站在这里，它替人挡着雨。 */
  shelters(point: ReadonlyVec3): boolean {
    if (this.tags.includes('shelter') && planar(this.position, point) < UNDERNEATH) return true;
    const patch = this.dryPatch;
    return patch !== undefined && planar(patch.center, point) < patch.radius;
  }

  signal(name: string): void {
    signalCreature(this.world, this.entity, name);
  }

  /** 把它往一处拖，站在地上才拖得动。 */
  dragTo(point: ReadonlyVec3, step: number): void {
    const { mover } = this.creature;
    if (mover.mode !== 'walk') return;
    const position = mover.position as Vec3;
    const gap = planar(position, point);
    if (gap < 1e-3) return;
    const share = Math.min(1, step / gap);
    position[0] += (point[0] - position[0]) * share;
    position[2] += (point[2] - position[2]) * share;
  }
}

/** 场上全部的怪，每步更新；新出来的自动加进来。 */
export class Foes {
  readonly all: Foe[] = [];
  /** 刚出场、还没报过的。 */
  readonly newcomers: Foe[] = [];
  private readonly world: World;
  private readonly level: LevelConfig;
  private readonly known = new Map<Entity, Foe>();

  constructor(world: World, level: LevelConfig) {
    this.world = world;
    this.level = level;
  }

  update(): void {
    this.all.length = 0;
    for (const entity of this.known.keys()) if (!this.world.get(entity, Body)) this.known.delete(entity);
    for (const [entity, , { definition }] of this.world.query(Body, Creature)) {
      let foe = this.known.get(entity);
      if (!foe) {
        foe = new Foe(this.world, entity, definition.replace(/^creatures\//, ''), this.level);
        this.known.set(entity, foe);
        this.newcomers.push(foe);
      }
      this.all.push(foe);
    }
  }

  get(entity: Entity): Foe | undefined {
    return this.known.get(entity);
  }

  get boss(): Foe | undefined {
    return this.all.find((foe) => foe.isBoss);
  }

  /** 从 from 看向 to，走到几成会碰到哪只大家伙的身子；一路没有就是 1。已经在它身子里的不算。 */
  clearShare(from: ReadonlyVec3, to: ReadonlyVec3, margin: number): number {
    const bulks = this.within(from, distance(from, to)).flatMap((foe) => foe.bulk());
    return Math.min(1, ...bulks.map(({ position, radius }) => entry(position, radius + margin, from, to)));
  }

  /** 离人 range 米以内的，不管死活。 */
  within(point: ReadonlyVec3, range: number): Foe[] {
    // 先按身子粗筛，大家伙的腕能伸出十来米
    return this.all.filter((foe) => planar(foe.position, point) < range + (foe.isBoss ? 14 : 4));
  }
}

/** 线段进球的地方占全长几成；没碰到、起点就在球里都是 1。 */
function entry(center: ReadonlyVec3, radius: number, from: ReadonlyVec3, to: ReadonlyVec3): number {
  const [travel, offset] = [sub(to, from), sub(from, center)];
  const a = dot(travel, travel);
  const b = dot(offset, travel);
  const c = dot(offset, offset) - radius * radius;
  const inside = b * b - a * c;
  if (c <= 0 || b >= 0 || inside < 0) return 1;
  return Math.min(1, (-b - Math.sqrt(inside)) / a);
}

export function nearest(spheres: readonly HurtSphere[], point: ReadonlyVec3): HurtSphere | undefined {
  let best: HurtSphere | undefined;
  let bestGap = Infinity;
  for (const sphere of spheres) {
    const gap = distance(sphere.position, point) - sphere.radius;
    if (gap < bestGap) [best, bestGap] = [sphere, gap];
  }
  return best;
}
