import {
  type ContentLibrary,
  Emitter,
  type Entity,
  Interpolated,
  type Levels,
  Parent,
  type PluginContext,
  type System,
  type SystemContext,
  Transform,
  type Weather,
  type World,
} from '#engine';
import type { z } from 'zod';
import type { Creature as SimulatedCreature } from '../creature/creature.ts';
import type { CreatureDefinition } from '../creature/definition.ts';
import { type CreatureEvent, CreatureSimulation } from '../creature/simulation.ts';
import type { Surroundings, Target } from '../creature/surroundings.ts';
import { quat, rotate, vec3, yawOf } from '../math/vector.ts';
import { Pose } from '../rig/pose.ts';
import { BodyPlans, wornModels } from './bodyPlans.ts';
import { shareAfter } from './bodySystem.ts';
import { Body, Creature, Encounter, Herd, type HerdData, Hunter } from './components.ts';
import { HunterTargets } from './hunterTargets.ts';
import { RainForecast } from './rainForecast.ts';
import { ScenePerception } from './scenePerception.ts';

/** 事件留多久给别处来取，秒。 */
const REPORT_LIFETIME = 1;

/** 固定步：场景里带 Creature 的实体都交给模拟走一步，再把位置写回来。 */
export class HerdSystem implements System {
  readonly name = 'creatures.herd';
  readonly phase = 'fixed';
  private readonly context: PluginContext;
  private readonly hunters = new HunterTargets();
  private readonly plans: BodyPlans;
  private readonly forecasts = new WeakMap<Weather, RainForecast>();

  constructor(context: PluginContext) {
    this.context = context;
    this.plans = new BodyPlans(context.content);
  }

  update({ world, weather, levels, time, dt }: SystemContext): void {
    if ([...world.query(Creature)].length + [...world.query(Hunter)].length === 0) return;
    const herd = [...world.query(Herd)][0]?.[1] ?? this.gather(world, levels);
    this.syncMembers(world, herd);
    holdMeters(world);
    const { ground, shelters, holds, solids, walls } = herd.perception;
    const rain = this.forecast(weather).read(time);
    const surroundings: Surroundings = { ...rain, ground, shelters, holds, solids, walls, targets: [] };
    const targets: Target[] = this.hunters.update(world, surroundings, herd.simulation, dt);
    const encounter = [...world.query(Encounter)][0]?.[1];
    herd.simulation.pacing = encounter?.pacing;
    herd.simulation.attention = encounter?.attention;
    const events = herd.simulation.step({ ...surroundings, targets }, dt);
    this.hunters.receive(world, events);
    this.report(herd, events, time);
    this.place(world);
  }

  private gather(world: World, levels: Levels): HerdData {
    const simulation = new CreatureSimulation(this.context.random);
    const perception = new ScenePerception(world, levels);
    perception.offerSlots(world, simulation.slots);
    return world.set(world.create(), Herd, { simulation, perception, members: new Map(), reports: [] });
  }

  private forecast(weather: Weather): RainForecast {
    const known = this.forecasts.get(weather);
    if (known) return known;
    const forecast = new RainForecast(weather);
    this.forecasts.set(weather, forecast);
    return forecast;
  }

  /** 新出现的怪放进模拟，实体没了的从模拟里拿走。 */
  private syncMembers(world: World, { simulation, members }: HerdData): void {
    for (const [entity, id] of members) {
      if (world.get(entity, Creature)) continue;
      simulation.remove(id);
      members.delete(entity);
    }
    for (const [entity, config] of [...world.query(Creature)]) {
      if (members.has(entity)) continue;
      const creature = this.enter(world, entity, config, simulation);
      if (creature) members.set(entity, creature.id);
    }
  }

  /** 身子长短要照模型来，模型没载完就等下一步再进场。 */
  private enter(
    world: World,
    entity: Entity,
    { definition: path, slot, ...options }: z.output<typeof Creature.schema>,
    simulation: CreatureSimulation,
  ): SimulatedCreature | undefined {
    if (world.get(entity, Parent) !== undefined) throw new Error(`${path} 要放在场景最外层，它自己会走`);
    const models = wornModels(world, entity);
    if (!models) return undefined;
    const { definition, retargets } = this.plans.fit(path, models);
    const { position, rotation } = world.require(entity, Transform);
    const yaw = yawOf(rotate([0, 0, 1], [...rotation]));
    const creature = simulation.spawn(definition, {
      position: [...position],
      yaw,
      slot: slot ?? undefined,
      ...options,
    });
    world.set(entity, Interpolated, { position: position.slice(), rotation: rotation.slice() });
    world.set(entity, Body, {
      creature,
      rendered: new Pose(definition.rig.skeleton),
      drawnStep: -1,
      emitters: this.attachEmitters(entity, definition),
      retargets,
    });
    return creature;
  }

  /** 每个喷口一个子实体，平时关着。vfx 还没做的特效先跳过。 */
  private attachEmitters(entity: Entity, { config }: CreatureDefinition): ReadonlyMap<string, Entity> {
    const ready = effectsIn(this.context.content);
    const entries = Object.entries(config.emitters).filter(([, { effect }]) => ready.has(effect));
    return new Map(
      entries.map(([name, { effect }]) => {
        const components = { [Emitter.name]: { effect, active: false, rate: 0 } };
        return [name, this.context.spawn({ name: `emitter_${name}`, components }, entity)];
      }),
    );
  }

  private report({ reports }: HerdData, events: readonly CreatureEvent[], time: number): void {
    const stale = reports.findIndex((report) => report.time > time - REPORT_LIFETIME);
    reports.splice(0, stale < 0 ? reports.length : stale);
    const entities = new Map(
      [...this.context.world.query(Body)].map(([entity, { creature }]) => [creature.id, entity]),
    );
    for (const event of events) reports.push({ time, entity: entities.get(event.creature)!, event });
  }

  private place(world: World): void {
    for (const [, { creature }, transform] of world.query(Body, Transform)) {
      const { previousPose: from, pose: to } = creature;
      // 引擎再在两个固定步之间插值，和 bodySystem 画的姿态对得上
      const share = shareAfter(creature, 1);
      transform.position.set(vec3.lerp(from.originPosition, to.originPosition, share));
      transform.rotation.set(quat.slerp(from.originRotation, to.originRotation, share));
    }
  }
}

/** 演示时各个量停在写好的值上，反复演多少遍都一样。 */
function holdMeters(world: World): void {
  for (const [, { creature }, { showcase, meters }] of world.query(Body, Creature)) {
    if (showcase) for (const [name, value] of Object.entries(meters)) creature.meters.set(name, value);
  }
}

function effectsIn(content: ContentLibrary): ReadonlySet<string> {
  return new Set(content.list('effects/'));
}
