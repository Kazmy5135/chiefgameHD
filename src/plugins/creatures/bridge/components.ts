import { defineComponent, defineRuntimeComponent, type Entity, type ModelAsset } from '#engine';
import { z } from 'zod';
import { showcaseSchema } from '../behavior/showcase.ts';
import type { Creature as SimulatedCreature } from '../creature/creature.ts';
import type { CreatureEvent, CreatureSimulation } from '../creature/simulation.ts';
import type { Pose } from '../rig/pose.ts';
import type { Retarget } from '../rig/retarget.ts';
import type { HunterDummy } from '../target/hunterDummy.ts';
import type { ScenePerception } from './scenePerception.ts';

const meters = z.record(z.string(), z.number()).default({});

/** 一只怪。放在场景最外层，位置和朝向取自 Transform，之后由它自己走。 */
export const Creature = defineComponent(
  'Creature',
  z.strictObject({
    /** 总表，如 `creatures/old_boiler`。 */
    definition: z.string(),
    /** 一出场就占着这一类位置里最近的一处，如 `lamp_hook`。 */
    slot: z.string().optional(),
    /** 出场时各个量是多少，不写用总表里的。 */
    meters,
    /** 写了就不想事情，反复演这一个动作；meters 也一直停在写的值上。 */
    showcase: showcaseSchema.optional(),
  }),
);

/** 展台：在这个位置放一只怪，反复演一个动作。要换就整份重新 set，下一步换上。 */
export const CreatureExhibit = defineComponent(
  'CreatureExhibit',
  showcaseSchema.extend({
    /** 预制体名，如 `old_boiler`，对应 `content/prefabs/creatures/old_boiler.json`。 */
    creature: z.string(),
    meters,
  }),
);

/** 怪物眼里的猎手。玩家和占位靶子都挂它，脚底在实体原点。 */
export const Hunter = defineComponent(
  'Hunter',
  z.strictObject({
    radius: z.number().positive().default(0.35),
    height: z.number().positive().default(1.8),
    /** still 站着当靶子，roam 自己绕圈、下雨前往屋檐跑；player 的位置由别处写。 */
    control: z.enum(['player', 'still', 'roam']).default('player'),
  }),
);

/** 一只怪在引擎里的那一半：模拟对象、这一帧画出来的姿态、换到各个模型上的对照。 */
export interface CreatureBody {
  readonly creature: SimulatedCreature;
  readonly rendered: Pose;
  /** 特效名 → 挂在身上的子实体。 */
  readonly emitters: ReadonlyMap<string, Entity>;
  readonly retargets: ReadonlyMap<ModelAsset, Retarget>;
}

export const Body = defineRuntimeComponent<CreatureBody>('Creature.Body');

export type ExhibitConfig = z.output<typeof CreatureExhibit.schema>;

/** 展台上现在放着哪只，照哪份配置放的。 */
export const Exhibited = defineRuntimeComponent<{
  readonly config: ExhibitConfig;
  readonly entity: Entity;
}>('CreatureExhibit.Current');

export interface HunterTrack {
  readonly previous: Float32Array;
  readonly velocity: number[];
  readonly dummy: HunterDummy | undefined;
}

export const Track = defineRuntimeComponent<HunterTrack>('Hunter.Track');

/** 带时间的事件，time 是模拟时间，秒。 */
export interface CreatureReport {
  readonly time: number;
  readonly entity: Entity;
  readonly event: CreatureEvent;
}

/** 全场共用的一份，换场景时跟着世界一起清掉。 */
export interface HerdData {
  readonly simulation: CreatureSimulation;
  readonly perception: ScenePerception;
  /** 实体 → 模拟里的编号。 */
  readonly members: Map<Entity, number>;
  readonly reports: CreatureReport[];
}

export const Herd = defineRuntimeComponent<HerdData>('Creature.Herd');
