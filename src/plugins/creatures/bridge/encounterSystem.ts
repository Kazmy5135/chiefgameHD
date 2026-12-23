import { type PluginContext, type System, type SystemContext, triple, type World } from '#engine';
import { z } from 'zod';
import { ambushSchema } from '../behavior/ambush.ts';
import { Pacing, pacingSchema } from '../behavior/pacing.ts';
import { Creature, Encounter } from './components.ts';

/** 这一局里的一只怪，字段同 `Creature` 组件。 */
const member = z.strictObject({
  name: z.string(),
  /** 预制体名，如 `kettle_crab`，对应 `content/prefabs/creatures/`。 */
  creature: z.string(),
  position: triple,
  /** 朝哪，度，0 朝 +Z。 */
  yaw: z.number().default(0),
  slot: z.string().optional(),
  ambush: ambushSchema.optional(),
  posture: z.string().optional(),
  meters: z.record(z.string(), z.number()).optional(),
  isDormant: z.boolean().optional(),
});

/** `content/encounters/*.json`：一局里放哪些怪、怎么排队出手。 */
export const encounterSchema = z.strictObject({
  pacing: pacingSchema,
  /** 离人这么远以外的怪省着算，动得慢几拍，米；雾里看不出来。 */
  attention: z.number().positive().default(36),
  /** 沸雨烫怪的伤害乘几：人少的局里人的伤害放大几倍，它也跟着放大几倍。 */
  scaldFactor: z.number().min(0).default(1),
  creatures: z.array(member),
});

/** 开局、重来时换上这一局的怪：场景里原来摆的全拿走，从头放一遍。 */
export function startEncounter(world: World, path: string): void {
  endEncounter(world);
  world.set(world.create(), Encounter, { path, pacing: undefined, attention: undefined, isStaged: false });
}

/** 不玩了：不再排队出手，场上的怪留着。 */
export function endEncounter(world: World): void {
  for (const [entity] of [...world.query(Encounter)]) world.destroy(entity);
}

/** 排在怪物模拟之前，换上的当步就能动。 */
export class EncounterSystem implements System {
  readonly name = 'creatures.encounter';
  readonly phase = 'fixed';
  private readonly context: PluginContext;

  constructor(context: PluginContext) {
    this.context = context;
  }

  update({ world }: SystemContext): void {
    for (const [entity, { path, isStaged }] of [...world.query(Encounter)]) {
      if (isStaged) continue;
      const config = this.context.content.load(path, encounterSchema);
      for (const [old] of [...world.query(Creature)]) this.context.despawn(old);
      for (const { name, creature, position, yaw, ...options } of config.creatures) {
        this.context.spawn({
          name,
          prefab: `prefabs/creatures/${creature}`,
          components: {
            Transform: { position, rotation: [0, yaw, 0] },
            Creature: { scaldFactor: config.scaldFactor, ...options },
          },
        });
      }
      const { attention, pacing } = config;
      world.set(entity, Encounter, { path, isStaged: true, attention, pacing: new Pacing(pacing) });
    }
  }
}
