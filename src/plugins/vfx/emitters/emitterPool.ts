import {
  Emitter,
  WorldMatrix,
  type Entity,
  type Levels,
  type Weather,
  type WeatherState,
  type World,
} from '#engine';
import type { EffectLayer, EffectLibrary } from '../effects/effectLibrary.ts';
import type { Emission } from '../effects/schema.ts';
import type { AppearanceKind } from '../effects/appearanceSchema.ts';
import { BLOCK_SIZE, BlockAllocator } from './blockAllocator.ts';
import { EmissionClock, peakPopulation } from './emissionClock.ts';
import { blockLayout, emitterLayout } from './emitterRecord.ts';
import { Replay } from './components.ts';
import { footingUnder, type FootingPoint } from './footing.ts';
import { positionOf } from './position.ts';
import type { SimulationStep } from './simulationPlan.ts';

const MAX_WARMUP = 8;
/** 天气时刻一帧里差出这么多才算跳过去，要重新空跑；快走一点不算，秒。 */
const JUMP = 0.5;

/** 喷口这一帧和上一帧的世界矩阵。 */
interface Place {
  readonly current: ArrayLike<number>;
  readonly previous: ArrayLike<number>;
}

/** 喷口这一帧的样子；脚下的材质不对时没有位置，也不喷。 */
interface Nozzle {
  readonly rate: number;
  readonly active: boolean;
  readonly every: number;
  readonly place: Place | undefined;
}

/** 一个实体上的一层特效。 */
interface Instance {
  readonly layer: EffectLayer;
  readonly seed: number;
  readonly clock: EmissionClock;
  readonly blocks: readonly number[];
  place: Place;
  /** 这一帧里喷口从 origin 走到 place.current 的位置。 */
  origin: readonly number[];
  velocity: readonly number[];
  rate: number;
  isActive: boolean;
  /** 停喷之后过了多少秒；等最后一个粒子消散再收回槽位，实体没了也一样。 */
  idle: number;
}

/** 一帧交给显卡的全部发射器数据。 */
export interface EmitterFrame {
  readonly blockCount: number;
  readonly blocks: ArrayBuffer;
  /** 各步的发射器状态首尾相接，每步占 emitterStride 字节。 */
  readonly emitters: ArrayBuffer;
  readonly emitterStride: number;
}

/** 这一帧发射器要看的外界；画面帧里都有。 */
export interface Surroundings {
  readonly world: World;
  readonly weather: Weather;
  readonly levels: Levels;
  readonly dt: number;
}

/** 把世界里的 Emitter 组件变成显卡上的粒子槽和每步的发射指令。 */
export class EmitterPool {
  private readonly library: EffectLibrary;
  private readonly blockCount: number;
  private allocator: BlockAllocator;
  private readonly density: number;
  private readonly instances = new Map<string, Instance>();
  /** 因为槽不够没播过的层；每种只报一次，不刷屏。 */
  private readonly rejected = new Set<string>();
  /** 每个喷口开过几次；喷完就把槽还回去，靠它让下一次和这一次不一样。 */
  private readonly plays = new Map<string, number>();
  /** 上一帧的天气和它的偏移；变了就是换了场景或跳了时刻。 */
  private timeline: { readonly weather: Weather; readonly offset: number } | undefined;

  /** density：画质档对粒子数量的缩放。 */
  constructor(library: EffectLibrary, capacity: number, density: number) {
    this.library = library;
    this.blockCount = Math.floor(capacity / BLOCK_SIZE);
    this.allocator = new BlockAllocator(this.blockCount);
    this.density = density;
  }

  /** 换场景：全部重来，槽位按同样的次序再分一遍，截图才能重现。 */
  reset(): void {
    this.allocator = new BlockAllocator(this.blockCount);
    this.instances.clear();
    this.rejected.clear();
    this.plays.clear();
    this.timeline = undefined;
  }

  has(kind: AppearanceKind): boolean {
    return [...this.instances.values()].some(({ layer }) => layer.appearance.kind === kind);
  }

  /** 跟上世界的变化，返回需要预先空跑多少秒：场景刚出现、或天气跳到别的时刻时才大于 0。 */
  sync({ world, weather, levels, dt }: Surroundings): number {
    const jump = Math.abs((this.timeline?.offset ?? 0) - weather.offset);
    const isFresh = this.timeline?.weather !== weather || jump > JUMP;
    this.timeline = { weather, offset: weather.offset };
    const seen = new Set<string>();
    for (const [entity, emitter, matrix] of world.query(Emitter, WorldMatrix)) {
      const { layers } = this.library.effect(emitter.effect);
      const { every = Infinity } = world.get(entity, Replay) ?? {};
      const needsFooting = emitter.active && layers.some(({ emission }) => emission.ground);
      const footing = needsFooting ? footingUnder(world, positionOf(matrix.current), levels) : undefined;
      for (const layer of layers) {
        const key = `${entity}/${layer.name}`;
        seen.add(key);
        const place = placeOn(layer.emission, matrix, footing);
        this.drive(key, entity, layer, { ...emitter, every, active: emitter.active && !!place, place }, dt);
      }
    }
    this.retire(seen, dt);
    return isFresh ? this.warmupTime() : 0;
  }

  /** 没喷过的不占槽：一只怪身上十几个喷口，同时开的只有两三个。 */
  private drive(key: string, entity: Entity, layer: EffectLayer, nozzle: Nozzle, dt: number): void {
    const known = this.instances.get(key);
    const instance = known ?? (nozzle.active ? this.create(key, entity, nozzle, layer) : undefined);
    if (!instance) return;
    const place = nozzle.place ?? instance.place;
    update(instance, nozzle, place, startOf(place, layer.emission, known), dt);
  }

  /** 推进每个发射器的时钟，写出这一帧各步的状态。 */
  advance(steps: readonly SimulationStep[], weather: WeatherState): EmitterFrame {
    const instances = [...this.instances.values()];
    const blockCount = instances.reduce((sum, { blocks }) => sum + blocks.length, 0);
    const blocks = new ArrayBuffer(Math.max(1, blockCount) * blockLayout.stride);
    let cursor = 0;
    instances.forEach((instance, emitter) => {
      instance.blocks.forEach((block, i) => {
        const record = { emitter, firstSlot: block * BLOCK_SIZE, firstLane: i * BLOCK_SIZE };
        blockLayout.write(blocks, cursor++ * blockLayout.stride, record);
      });
    });

    // 存储缓冲的偏移要按 256 字节对齐
    const emitterStride = Math.ceil((Math.max(1, instances.length) * emitterLayout.stride) / 256) * 256;
    const emitters = new ArrayBuffer(Math.max(1, steps.length) * emitterStride);
    steps.forEach((step, stepIndex) => {
      instances.forEach((instance, i) => {
        const offset = stepIndex * emitterStride + i * emitterLayout.stride;
        const path = step.isWarmup ? [1, 1] : [stepIndex / steps.length, (stepIndex + 1) / steps.length];
        writeEmitter(emitters, offset, instance, step, weather, path);
      });
    });
    return { blockCount, blocks, emitters, emitterStride };
  }

  private create(
    key: string,
    entity: Entity,
    { rate }: { rate: number },
    layer: EffectLayer,
  ): Instance | undefined {
    const population = peakPopulation(layer.emission, Math.max(1, rate) * this.density);
    const blocks = this.allocator.allocate(Math.ceil(population / BLOCK_SIZE));
    if (!blocks) {
      if (!this.rejected.has(layer.name)) console.warn(`[vfx] 粒子槽用完了，${layer.name} 有几次没播`);
      this.rejected.add(layer.name);
      return undefined;
    }
    const play = this.plays.get(key) ?? 0;
    this.plays.set(key, play + 1);
    const identity = Math.imul(entity, 0x9e3779b1) ^ Math.imul(layer.index + 1, 0x85ebca6b);
    const seed = (identity ^ Math.imul(play, 0xc2b2ae35)) >>> 0;
    const instance: Instance = {
      layer,
      seed,
      clock: new EmissionClock(layer.emission, seed, this.density),
      blocks,
      place: { current: [], previous: [] },
      origin: [0, 0, 0],
      velocity: [0, 0, 0],
      rate,
      isActive: false,
      idle: 0,
    };
    this.instances.set(key, instance);
    return instance;
  }

  private retire(seen: ReadonlySet<string>, dt: number): void {
    for (const [key, instance] of this.instances) {
      if (!seen.has(key)) {
        instance.isActive = false;
      }
      instance.idle = instance.isActive ? 0 : instance.idle + dt;
      if (instance.idle > instance.layer.emission.life[1]) {
        this.allocator.release(instance.blocks);
        this.instances.delete(key);
      }
    }
  }

  private warmupTime(): number {
    const lives = [...this.instances.values()]
      .filter(({ layer }) => layer.emission.prewarm)
      .map(({ layer }) => layer.emission.life[1]);
    return Math.min(Math.max(0, ...lives), MAX_WARMUP);
  }
}

/** 要看脚下的层喷在脚下那块面上，材质不对就不喷；其余的喷在实体自己的位置。 */
function placeOn({ ground }: Emission, own: Place, footing: FootingPoint | undefined): Place | undefined {
  if (!ground) return own;
  if (!footing || !ground.includes(footing.material)) return undefined;
  return { current: footing.matrix, previous: footing.matrix };
}

/** 喷口这一帧从哪走过来。脚下的面没有上一帧，接着喷的从上回那一点算起；刚开的就在原地。 */
function startOf(place: Place, { ground }: Emission, known: Instance | undefined): readonly number[] {
  if (!known) return positionOf(place.current);
  if (!ground) return positionOf(place.previous);
  return positionOf(known.isActive ? known.place.current : place.current);
}

function update(
  instance: Instance,
  { rate, active, every }: Nozzle,
  place: Place,
  origin: readonly number[],
  dt: number,
): void {
  instance.origin = origin;
  instance.velocity = positionOf(place.current).map((end, i) => (dt > 0 ? (end - origin[i]) / dt : 0));
  instance.place = place;
  instance.rate = rate;
  if (active && (!instance.isActive || instance.clock.time >= every)) instance.clock.restart();
  instance.isActive = active;
}

/** path：这一步在本帧位移里的起止，0–1；喷口走得快时，粒子才会沿路撒开而不是挤成一堆。 */
function writeEmitter(
  target: ArrayBuffer,
  offset: number,
  instance: Instance,
  step: SimulationStep,
  weather: WeatherState,
  path: readonly number[],
): void {
  const { layer, clock, isActive, origin } = instance;
  const matrix = instance.place.current;
  const isEmitting = isActive && (!step.isWarmup || layer.emission.prewarm);
  const spawn = isEmitting ? clock.step(step.dt, instance.rate, weather) : { first: 0, count: 0, vigor: 1 };
  const capacity = instance.blocks.length * BLOCK_SIZE;
  const end = positionOf(matrix);
  const [previousPosition, position] = path.map((t) =>
    origin.map((start, i) => start + (end[i] - start) * t),
  );
  emitterLayout.write(target, offset, {
    axisX: [matrix[0], matrix[1], matrix[2]],
    axisY: [matrix[4], matrix[5], matrix[6]],
    axisZ: [matrix[8], matrix[9], matrix[10]],
    position,
    previousPosition,
    velocity: instance.velocity,
    layer: layer.index,
    seed: instance.seed,
    capacity,
    spawnFirst: spawn.first,
    spawnCount: Math.min(spawn.count, capacity),
    vigor: spawn.vigor,
    isActive: isActive ? 1 : 0,
  });
}
