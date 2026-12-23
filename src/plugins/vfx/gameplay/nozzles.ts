import {
  Attachment,
  defineRuntimeComponent,
  Emitter,
  Parent,
  Transform,
  type Entity,
  type PluginContext,
  type World,
} from '#engine';
import { quat, vec3 } from 'wgpu-matrix';
import type { EffectLibrary } from '../effects/effectLibrary.ts';

type Point = readonly number[];

/** 特效摆在哪：没有 parent 就是世界坐标，up 是往哪喷。 */
export interface Placement {
  readonly position: Point;
  readonly up?: Point;
  readonly scale?: number | Point;
  readonly parent?: Entity;
  /** 挂在 parent 模型的哪个节点上，位置和朝向都相对它。 */
  readonly node?: string;
}

/** 放一次的喷口还剩多少秒收走。 */
const Expiry = defineRuntimeComponent<{ remaining: number }>('EffectExpiry');
/** 一直留着的喷口叫什么名字。 */
const Stream = defineRuntimeComponent<string>('EffectStream');

const UP = [0, 1, 0] as const;

/** 玩的时候临时要的喷口：打中一下放一次的，和身上一直冒的。 */
export class Nozzles {
  private readonly context: Pick<PluginContext, 'world' | 'spawn' | 'despawn'>;
  private readonly library: EffectLibrary;

  constructor(context: Pick<PluginContext, 'world' | 'spawn' | 'despawn'>, library: EffectLibrary) {
    this.context = context;
    this.library = library;
  }

  /** 放一次，喷完自己收走；已经飞出去的粒子照样落完。 */
  burst(effect: string, placement: Placement): void {
    const path = `effects/${effect}`;
    const entity = this.create(path, placement);
    this.context.world.set(entity, Expiry, { remaining: this.library.playTime(path) });
  }

  /** 一直开着的，每帧来报一次位置和强弱；name 相同就是同一个。rate 为 0 时关上，等下次再开。 */
  stream(name: string, effect: string, rate: number, placement: Placement): void {
    const { world } = this.context;
    const known = this.find(world, name, placement.parent);
    if (known === undefined && rate <= 0) return;
    const entity = known ?? this.create(`effects/${effect}`, placement);
    if (known === undefined) world.set(entity, Stream, name);
    else place(world.require(entity, Transform), placement);
    world.set(entity, Emitter, { effect: `effects/${effect}`, rate, active: rate > 0 });
  }

  update(dt: number): void {
    const { world, despawn } = this.context;
    for (const [entity, expiry] of [...world.query(Expiry)]) {
      expiry.remaining -= dt;
      if (expiry.remaining <= 0) despawn(entity);
    }
  }

  private create(effect: string, placement: Placement): Entity {
    const { world, spawn } = this.context;
    const entity = spawn({ name: effect, components: { Emitter: { effect } } }, placement.parent);
    place(world.require(entity, Transform), placement);
    if (placement.node !== undefined) world.set(entity, Attachment, { node: placement.node });
    return entity;
  }

  private find(world: World, name: string, parent: Entity | undefined): Entity | undefined {
    for (const [entity, known] of world.query(Stream)) {
      if (known === name && world.get(entity, Parent) === parent) return entity;
    }
    return undefined;
  }
}

function place(
  {
    position,
    rotation,
    scale: size,
  }: { position: Float32Array; rotation: Float32Array; scale: Float32Array },
  { position: at, up = UP, scale = 1 }: Placement,
): void {
  position.set(at);
  quat.rotationTo([...UP], vec3.normalize([...up]), rotation);
  size.set(typeof scale === 'number' ? [scale, scale, scale] : scale);
}
