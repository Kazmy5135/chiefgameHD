import { defineComponent, defineRuntimeComponent, type Entity, type ModelAsset } from '#engine';
import { z } from 'zod';
import { ambushSchema } from '../behavior/ambush.ts';
import type { Pacing } from '../behavior/pacing.ts';
import { showcaseSchema } from '../behavior/showcase.ts';
import type { Creature as SimulatedCreature } from '../creature/creature.ts';
import type { CreatureEvent, CreatureSimulation } from '../creature/simulation.ts';
import type { Pose } from '../rig/pose.ts';
import type { Retarget } from '../rig/retarget.ts';
import type { HunterDummy } from '../target/hunterDummy.ts';
import type { ScenePerception } from './scenePerception.ts';

const meters = z.record(z.string(), z.number()).default({});
const slot = z.string().nullable().default(null);

/** 一只怪。放在场景最外层，位置和朝向取自 Transform，之后由它自己走。 */
export const Creature = defineComponent(
  'Creature',
  z.strictObject({
    /** 总表，如 `creatures/old_boiler`。 */
    definition: z.string(),
    /** 一出场就占着这一类位置里最近的一处，如 `throne`；null 站在地上。 */
    slot,
    /** 出场时各个量是多少，不写用总表里的。 */
    meters,
    /** 先在这埋伏着，被惊动了再走到该去的地方；不写就一出场照平常那样过。 */
    ambush: ambushSchema.optional(),
    /** 还没被惊动时摆的站姿，要和效果图一样时用；不写用行为里的。 */
    posture: z.string().optional(),
    /** 一直睡着，谁来都不醒：老汽包只当屋檐用时写。 */
    isDormant: z.boolean().default(false),
    /** 沸雨烫它的伤害乘几。 */
    scaldFactor: z.number().min(0).default(1),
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
    /** 占着展台附近哪类位置演；null 站在台上，不管预制体里怎么写。 */
    slot,
    meters,
    /** 歇着的时候离展台这么远就回到出场的样子重来，米。钻进管子出不来的写小一点。 */
    leash: z.number().positive().default(10),
    /** 这个动作和清单里的机位不一样的地方：盯着多高，近几倍，再绕过去、抬高多少度；at 是不跟着它走，一直盯着展台坐标里的这一点。 */
    view: z
      .strictObject({
        height: z.number().optional(),
        zoom: z.number().positive().default(1),
        yaw: z.number().default(0),
        pitch: z.number().default(0),
        at: z.tuple([z.number(), z.number(), z.number()]).optional(),
      })
      .prefault({}),
  }),
);

/**
 * 拱肚：大触腕怪能挂在底下。实体放在拱正中的水面，+Z 朝拱口。
 * 一次给出两样东西：拱肚和拱口正面的抓点，和正中一个能左右挪的位置。
 */
export const Vault = defineComponent(
  'Vault',
  z.strictObject({
    /** 半个净宽；直墙多高开始起拱；从起拱的地方到拱顶多高，米。 */
    half: z.number().positive(),
    spring: z.number().min(0),
    rise: z.number().positive(),
    /** 石头从哪到哪，沿进深：后、前。触腕不会插进去。 */
    depth: z.tuple([z.number(), z.number()]),
    /** 拱圈凸出墙面多少，米；腕从拱口绕出来搭在它外面。 */
    lip: z.number().min(0).default(0.55),
    /** 沿进深哪几处有一排抓点。 */
    rows: z.array(z.number()).min(1),
    /** 正中的位置：kind 和怪物配置里的 slot.kind 对应，离水面多高，往左右各能挪多远。 */
    seat: z.strictObject({
      kind: z.string(),
      height: z.number().min(0),
      slide: z.number().positive(),
    }),
  }),
);

/**
 * 和 Slot 放在同一个实体上：待在那儿能挪多远，米。
 * 挂灯的梁写往一边能挪多远，沿实体的 X；管口写往里能钻多深，要装得下整条过路管；
 * 写 0 是背后没地方藏，过路管不用它。
 */
export const SlotRail = defineComponent('SlotRail', z.strictObject({ travel: z.number().min(0) }));

/** 怪物眼里的猎手。玩家和占位靶子都挂它，脚底在实体原点。 */
export const Hunter = defineComponent(
  'Hunter',
  z.strictObject({
    radius: z.number().positive().default(0.35),
    height: z.number().positive().default(1.8),
    /** still 站着当靶子，roam 自己绕圈、下雨前往屋檐跑；player 的位置由别处写。 */
    control: z.enum(['player', 'still', 'roam']).default('player'),
    /** 还剩几成血，玩法每步写；0 是倒下了，怪当他不在。 */
    health: z.number().min(0).max(1).default(1),
    /** 正滚着：打不着、抓不住，那一下的 `strike` 带 `evaded`。 */
    isEvading: z.boolean().default(false),
  }),
);

/** 一只怪在引擎里的那一半：模拟对象、这一帧画出来的姿态、换到各个模型上的对照。 */
export interface CreatureBody {
  readonly creature: SimulatedCreature;
  readonly rendered: Pose;
  /** rendered 正好是怪第几次走完的样子；还在插值的是 -1。 */
  drawnStep: number;
  /** 特效名 → 挂在身上的子实体。 */
  readonly emitters: ReadonlyMap<string, Entity>;
  readonly retargets: ReadonlyMap<ModelAsset, Retarget>;
}

export const Body = defineRuntimeComponent<CreatureBody>('Creature.Body');

export type ExhibitConfig = z.output<typeof CreatureExhibit.schema>;

/** 展台上现在放着哪只，照哪份配置放的。 */
export interface Exhibit {
  readonly config: ExhibitConfig;
  readonly entity: Entity;
}

export const Exhibited = defineRuntimeComponent<Exhibit>('CreatureExhibit.Current');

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

/** 正在玩的这一局放了哪些怪、怎么排队出手；全场一份。 */
export interface EncounterData {
  /** 配置，如 `encounters/scald_eaves`。 */
  readonly path: string;
  /** 换上以后才有。 */
  readonly pacing: Pacing | undefined;
  /** 离人多远以外的怪省着算，米。 */
  readonly attention: number | undefined;
  readonly isStaged: boolean;
}

export const Encounter = defineRuntimeComponent<EncounterData>('Creature.Encounter');
