import type { Random } from '#engine';
import type { Pacing } from '../behavior/pacing.ts';
import type { Strike } from '../combat/strikes.ts';
import { FORWARD, horizontalDistance, rotate, type Vec3, vec3 } from '../math/vector.ts';
import type { Footfall } from '../modules/gait.ts';
import { Creature, type CreatureOptions } from './creature.ts';
import type { CreatureDefinition, SlotRing } from './definition.ts';
import { LoopReader } from './loop.ts';
import { type Slot, SlotBoard } from './slots.ts';
import type { Surroundings, Target } from './surroundings.ts';

/** 模拟往外说的事：伤害给猎手，落脚给震动、水花和声音，状态给界面和调试。 */
export type CreatureEvent =
  | ({ readonly type: 'strike'; readonly creature: number } & Strike)
  | ({ readonly type: 'footfall'; readonly creature: number } & Footfall)
  | { readonly type: 'signal'; readonly creature: number; readonly name: string }
  | { readonly type: 'state'; readonly creature: number; readonly from: string; readonly to: string };

export interface SpawnOptions extends CreatureOptions {
  readonly position: Readonly<Vec3>;
  readonly yaw: number;
  /** 一出场就占着这一类位置里最近的一个，如嵌在墙上。 */
  readonly slot?: string;
  /** 出场时各个量是多少，不写用配置里的。 */
  readonly meters?: Readonly<Record<string, number>>;
}

/** 出场时找位置的范围，米。 */
const SPAWN_REACH = 30;

/** 远处的怪几步里走一步。 */
const FAR_EVERY = 4;

/** 场上全部的怪。不依赖引擎，测试和离线导出直接用它。 */
export class CreatureSimulation {
  readonly creatures = new Map<number, Creature>();
  readonly slots = new SlotBoard();
  /** 几只小怪一起上时谁先谁后；不写就各打各的。 */
  pacing: Pacing | undefined;
  /** 离最近的人比这还远的，隔几步才走一步，省主线程；不写就全走满，米。 */
  attention: number | undefined;
  private readonly random: Random;
  private nextId = 1;
  private tick = 0;

  constructor(random: Random) {
    this.random = random;
  }

  spawn(definition: CreatureDefinition, options: SpawnOptions): Creature {
    const id = this.nextId++;
    const creature = new Creature(id, definition, this.random.fork(), options);
    creature.mover.place(options.position, options.yaw);
    for (const [name, value] of Object.entries(options.meters ?? {})) creature.meters.set(name, value);
    if (options.slot !== undefined) this.settleInSlot(creature, options.slot);
    this.creatures.set(id, creature);
    for (const [kind, ring] of Object.entries(definition.config.slots)) this.offerSlots(creature, kind, ring);
    return creature;
  }

  remove(id: number): void {
    this.slots.forget(id);
    this.creatures.delete(id);
  }

  step(world: Surroundings, dt: number): CreatureEvent[] {
    const events: CreatureEvent[] = [];
    // 提供位置的先走，挂在它身上的后走，才不会慢一拍。
    const order = [...this.creatures.values()].sort(
      (a, b) => Number(a.mover.mode !== 'walk') - Number(b.mover.mode !== 'walk'),
    );
    this.pacing?.update(world.targets, order, dt);
    const { slots, pacing } = this;
    this.tick++;
    for (const creature of order) {
      const { id } = creature;
      if (this.isResting(creature, world.targets)) {
        creature.rest();
        continue;
      }
      const from = creature.stateName;
      const { footfalls, strikes, signals } = creature.step({ world, slots, peers: order, pacing }, dt);
      const to = creature.stateName;
      if (to !== from) events.push({ type: 'state', creature: id, from, to });
      for (const footfall of footfalls) events.push({ type: 'footfall', creature: id, ...footfall });
      for (const strike of strikes) events.push({ type: 'strike', creature: id, ...strike });
      for (const name of signals) events.push({ type: 'signal', creature: id, name });
    }
    this.separate();
    return events;
  }

  /** 远处的轮着来，每只隔 FAR_EVERY 步走一步；跳在半空的不停。 */
  private isResting({ id, mover }: Creature, targets: readonly Target[]): boolean {
    const { attention } = this;
    if (attention === undefined || targets.length === 0 || mover.mode === 'leap') return false;
    if ((this.tick + id) % FAR_EVERY === 0) return false;
    return targets.every(({ position }) => horizontalDistance(position, mover.position) > attention);
  }

  private settleInSlot(creature: Creature, kind: string): void {
    const slot = this.slots.nearest(kind, creature.mover.position, SPAWN_REACH, creature.id);
    if (!slot) throw new Error(`${creature.definition.config.name} 出场要的位置 ${kind} 附近没有空的`);
    this.slots.claim(slot, creature.id);
    creature.mover.attach(slot);
  }

  private offerSlots(creature: Creature, kind: string, ring: SlotRing): void {
    const bone = creature.pose.skeleton.indexOf(ring.bone);
    const loop = ring.loop && new LoopReader(ring.loop, ring, creature.definition.rig);
    const open = (): boolean =>
      (ring.whenTag === undefined || creature.tags.includes(ring.whenTag)) &&
      !ring.unlessTags.some((tag) => creature.tags.includes(tag));
    for (let i = 0; i < ring.count; i++) {
      const angle = ((i + 0.5) / ring.count) * 2 * Math.PI;
      const outward = [Math.sin(angle), 0, Math.cos(angle)];
      const offset = vec3.addScaled(ring.center, outward, ring.radius);
      this.slots.add({
        kind,
        host: creature.id,
        open,
        read: () => {
          const rotation = creature.pose.worldRotation[bone];
          return {
            position: vec3.add(creature.pose.worldPosition[bone], rotate(offset, rotation)),
            up: rotate(ring.up, rotation),
            forward: rotate(ring.radius > 0 ? outward : FORWARD, rotation),
            loop: loop?.read(creature.pose, creature.values),
          };
        },
      } satisfies Slot);
    }
  }

  /** 走着的怪互相推开，大的不让小的。 */
  private separate(): void {
    const walkers = [...this.creatures.values()].filter(({ mover }) => mover.mode === 'walk');
    walkers.forEach((a, i) => {
      for (const b of walkers.slice(i + 1)) {
        const offset = vec3.sub(b.mover.position, a.mover.position);
        offset[1] = 0;
        const distance = vec3.length(offset);
        const overlap = a.radius + b.radius - distance;
        if (overlap <= 0 || distance < 1e-6 || isUnderneath(a, b)) continue;
        const share = a.radius ** 2 / (a.radius ** 2 + b.radius ** 2);
        const push = vec3.scale(offset, (overlap / distance) * SEPARATION);
        vec3.addScaled(b.mover.position, push, share, b.mover.position);
        vec3.addScaled(a.mover.position, push, share - 1, a.mover.position);
      }
    });
  }
}

/** 每步推开重叠的几成；一次推完会看到瞬移。 */
const SEPARATION = 0.08;
/** 个头差这么多倍时，小的可以钻到大的底下。 */
const UNDERNEATH_RATIO = 4;

function isUnderneath(a: Creature, b: Creature): boolean {
  return Math.max(a.radius / b.radius, b.radius / a.radius) >= UNDERNEATH_RATIO;
}
