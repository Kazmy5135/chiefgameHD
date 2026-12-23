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
/** 水花从喷出来到散完，秒；实体留这么久，别的水花才不会借到它的编号。 */
const LIFETIME = 4;
/** 人的脚和小腿：推水的半径，和脚离水面多高还算碰到，米。 */
const HUNTER = { radius: 0.2, reach: 0.12, strength: 0.4, splashes: false } as const;

/**
 * 从小到大：溅起来的力气不超过 effort 就用它。cost 是占多少粒子，同特效文件的 amount；
 * 同一个东西溅过以后歇 rest 秒，大的水花还没落完不会再溅一蓬。
 */
const SPLASHES = [
  { effort: 0.6, effect: 'effects/water_step', cost: 0.1, rest: 0.6 },
  { effort: 1.6, effect: 'effects/water_plunge', cost: 0.45, rest: 1.2 },
  { effort: Infinity, effect: 'effects/water_slam', cost: 0.7, rest: 2.5 },
] as const;
/** 同时在空中的水花一共占多少粒子。旧王的腕子不停起落，不封顶会把全场的粒子用光。 */
const CREATURE_BUDGET = 4.5;
/** 人溅的水另留一份，怪再闹也有。 */
const HUNTER_BUDGET = 6;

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
  readonly cost: number;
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
    const hunter = this.hunterImpacts(levels.water);
    const creatures = this.plunges(levels.water, dt);
    for (const impact of affordable(hunter, HUNTER_BUDGET - this.spent)) this.splash(impact);
    for (const impact of affordable(creatures, CREATURE_BUDGET - this.spent)) this.splash(impact);
  }

  private get spent(): number {
    return this.live.reduce((sum, { cost }) => sum + cost, 0);
  }

  private retire(dt: number): void {
    const { world } = this.context;
    this.live = this.live.flatMap((splash) => {
      const { entity, emitter, left } = splash;
      // 换场景会清掉实体、编号从头数，所以认的是组件本身，不是编号。
      if (world.get(entity, Emitter) !== emitter) return [];
      if (left > dt) return [{ ...splash, left: left - dt }];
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
      const effort = disturber.radius * disturber.strength * speed;
      const doesSplash = disturber.splashes && effort > 0 && rest <= 0;
      if (doesSplash) impacts.push({ position: [x, level, z], effort, amount: 1 });
      this.plungers.set(entity, { height: y, rest: doesSplash ? splashFor(effort).rest : rest - dt });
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
    const { effect, cost } = splashFor(effort);
    const entity = this.context.spawn({
      name: 'water_splash',
      components: { Transform: { position: [...position] }, [Emitter.name]: { effect, rate: amount } },
    });
    const emitter = this.context.world.require(entity, Emitter);
    this.live.push({ entity, emitter, cost: cost * amount, left: LIFETIME });
  }
}

function splashFor(effort: number): (typeof SPLASHES)[number] {
  return SPLASHES.find((size) => effort <= size.effort)!;
}

/** 余下的份额 budget 里溅得起哪些，力气大的先挑。 */
export function affordable(impacts: readonly WaterImpact[], budget: number): WaterImpact[] {
  let left = budget;
  return impacts
    .toSorted((a, b) => b.effort - a.effort)
    .filter(({ effort, amount }) => {
      const cost = splashFor(effort).cost * amount;
      if (cost > left) return false;
      left -= cost;
      return true;
    });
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
