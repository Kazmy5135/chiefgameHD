import {
  Emitter,
  WorldMatrix,
  type Entity,
  type PluginContext,
  type System,
  type SystemContext,
} from '#engine';
import { GameEventReader, gameState, type GameEvent } from '#game';
import { WaterDisturber } from '../components.ts';

/** 往下扎得比这快才溅得起来，米/秒。走路抬脚落脚到不了。 */
const PLUNGE_SPEED = 1.6;
/** 比这还快是瞬移，不是砸下来的，米/秒。 */
const TELEPORT_SPEED = 60;
/** 同一个东西刚溅过，这么久以内不再溅，秒。 */
const REST = 0.35;
/** 水花从喷出来到散完，秒；实体留这么久，别的水花才不会借到它的编号。 */
const LIFETIME = 4;
/** 人的脚和小腿：推水的半径，和脚离水面多高还算碰到，米。 */
const HUNTER = { radius: 0.2, reach: 0.12, strength: 0.4, splashes: false } as const;

/** 从小到大：溅起来的力气不超过 effort 就用它。 */
const SPLASHES = [
  { effort: 0.6, effect: 'effects/water_step' },
  { effort: 1.6, effect: 'effects/water_plunge' },
  { effort: Infinity, effect: 'effects/water_slam' },
] as const;

type Point = readonly [x: number, y: number, z: number];

/** 一次溅水：在哪，多大力气（扎进水里的半径乘速度，米²/秒），喷多少。 */
export interface WaterImpact {
  readonly position: Point;
  readonly effort: number;
  readonly amount: number;
}

/** 会推水的东西上一帧多高，还要歇几秒才能再溅。 */
interface Plunger {
  readonly height: number;
  readonly rest: number;
}

interface LiveSplash {
  readonly entity: Entity;
  readonly emitter: unknown;
  readonly left: number;
}

/**
 * 东西打进水里溅起来的水。会推水的东西（WaterDisturber）往下扎进水面就溅一下，
 * 触腕砸水、怪踩进水里都不用另外写；人的脚步、翻滚、落水听玩法的事件。
 */
export class SplashSystem implements System {
  readonly name = 'water-rain.splash';
  /** 比变换层级早一步：新造的水花当帧就有位置。推水的东西因此晚一帧，看不出来。 */
  readonly phase = 'procedural';
  private readonly context: PluginContext;
  private readonly events = new GameEventReader();
  private plungers = new Map<Entity, Plunger>();
  private live: LiveSplash[] = [];

  constructor(context: PluginContext) {
    this.context = context;
  }

  update({ levels, dt }: SystemContext): void {
    this.retire(dt);
    if (!levels.hasWater) return;
    const impacts = [...this.plunges(levels.water, dt), ...this.hunterImpacts(levels.water)];
    for (const impact of impacts) this.splash(impact);
  }

  private retire(dt: number): void {
    const { world } = this.context;
    this.live = this.live.flatMap(({ entity, emitter, left }) => {
      // 换场景会清掉实体、编号从头数，所以认的是组件本身，不是编号。
      if (world.get(entity, Emitter) !== emitter) return [];
      if (left > dt) return [{ entity, emitter, left: left - dt }];
      this.context.despawn(entity);
      return [];
    });
  }

  /** 这一帧扎进水里的东西。 */
  private plunges(level: number, dt: number): WaterImpact[] {
    const impacts: WaterImpact[] = [];
    const before = this.plungers;
    this.plungers = new Map();
    for (const [entity, disturber, { current }] of this.context.world.query(WaterDisturber, WorldMatrix)) {
      const [x, y, z] = [current[12], current[13], current[14]];
      const { height, rest } = before.get(entity) ?? { height: undefined, rest: 0 };
      const speed = plungeSpeed(height, y, level, dt);
      const doesSplash = disturber.splashes && speed > 0 && rest <= 0;
      if (doesSplash) {
        const effort = disturber.radius * disturber.strength * speed;
        impacts.push({ position: [x, level, z], effort, amount: 1 });
      }
      this.plungers.set(entity, { height: y, rest: doesSplash ? REST : rest - dt });
    }
    return impacts;
  }

  private hunterImpacts(level: number): WaterImpact[] {
    const { world } = this.context;
    const hunter = gameState(world)?.hunter;
    const events = this.events.read(world);
    if (!hunter) return [];
    if (!world.get(hunter.entity, WaterDisturber)) world.set(hunter.entity, WaterDisturber, HUNTER);
    return events.flatMap((event) => hunterImpact(event, hunter.locomotion.isWading, level) ?? []);
  }

  private splash({ position, effort, amount }: WaterImpact): void {
    const { effect } = SPLASHES.find((size) => effort <= size.effort)!;
    const entity = this.context.spawn({
      name: 'water_splash',
      components: { Transform: { position: [...position] }, [Emitter.name]: { effect, rate: amount } },
    });
    this.live.push({ entity, emitter: this.context.world.require(entity, Emitter), left: LIFETIME });
  }
}

/** 从水面上扎下去有多快；没碰到水、太慢、瞬移都是 0。 */
export function plungeSpeed(before: number | undefined, now: number, level: number, dt: number): number {
  if (before === undefined || dt <= 0 || before <= level || now > level) return 0;
  const speed = (before - now) / dt;
  return speed >= PLUNGE_SPEED && speed <= TELEPORT_SPEED ? speed : 0;
}

/** 人的动作溅起多大的水。 */
export function hunterImpact(event: GameEvent, isWading: boolean, level: number): WaterImpact | undefined {
  const at = ([x, , z]: Point): Point => [x, level, z];
  switch (event.type) {
    case 'footstep':
      if (event.surface !== 'water') return undefined;
      return {
        position: at(event.position),
        effort: 0.3,
        amount: event.isRunning || event.isLaden ? 1 : 0.45,
      };
    case 'action':
      if (event.name !== 'roll' || !isWading) return undefined;
      return { position: at(event.position), effort: 1, amount: 0.8 };
    case 'fell_in':
      return { position: at(event.position), effort: 1.5, amount: 1.6 };
    case 'climbed_out':
      return { position: at(event.position), effort: 1, amount: 0.5 };
    default:
      return undefined;
  }
}
