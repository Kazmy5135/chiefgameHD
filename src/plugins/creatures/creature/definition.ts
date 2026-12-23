import { type ContentLibrary, type ModelAsset, triple } from '#engine';
import { z } from 'zod';
import { behaviorSchema, type BehaviorConfig } from '../behavior/behaviorSchema.ts';
import { vitalsSchema } from '../combat/vitals.ts';
import { bumpersSchema } from '../modules/bumpers.ts';
import { layDownSchema } from '../modules/layDown.ts';
import { dragSchema } from '../modules/drag.ts';
import { gaitSchema, swaySchema } from '../modules/gaitSchema.ts';
import { lifeSchema } from '../modules/life.ts';
import { meterSchema } from '../modules/meters.ts';
import { recoilSchema } from '../modules/recoil.ts';
import { compileMotions, type Motion } from '../motion/motion.ts';
import { motionsSchema } from '../motion/motionSchema.ts';
import { Rig } from '../rig/rig.ts';
import { rigSchema } from '../rig/rigSchema.ts';
import { Skeleton } from '../rig/skeleton.ts';
import { spineSchema } from '../modules/spine.ts';
import { suspensionSchema } from '../modules/suspension.ts';
import { boneNames } from '../modules/tentacleSchema.ts';
import { supportSchema } from './appendages.ts';
import { loopSchema } from './loop.ts';
import { moverSchema } from './mover.ts';

/** 特效挂在哪根骨头上；长什么样归 vfx。 */
const emitter = z.strictObject({
  bone: z.string(),
  offset: triple.default([0, 0, 0]),
  /** 往哪喷，模型轴；不写就朝上。 */
  direction: triple.default([0, 1, 0]),
  effect: z.string(),
  /** 一直开着，强度就是这个通道的值：灯囊的光。 */
  channel: z.string().optional(),
});

/** 身上能让别的怪待的位置，沿一圈均匀排开。 */
const slotRing = z.strictObject({
  bone: z.string(),
  count: z.int().positive(),
  /** 圆心相对骨头的位置，模型轴，米。 */
  center: triple,
  radius: z.number().min(0),
  /** 待着的怪头顶朝哪，模型轴。 */
  up: triple,
  /** 只在有这个标记的状态里开放；不写就一直开放。 */
  whenTag: z.string().optional(),
  /** 有这些标记的状态里不开放：翻倒了、死了。 */
  unlessTags: z.array(z.string()).default([]),
  /** 给长条的怪盘着的一圈，这时 radius 写 0。 */
  loop: loopSchema.optional(),
});

/** 一种怪的全部配置。动作、骨骼绑定、行为各在自己的文件里，这里引用。 */
export const creatureSchema = z.strictObject({
  name: z.string(),
  rig: z.string(),
  motions: z.string(),
  behavior: z.string(),
  /** 占地半径，米。 */
  radius: z.number().positive(),
  /** 走路、落地时身子中心离柱子和墙至少多远，米；不写按 radius 的七成，腿跨不过去的小怪要写。 */
  girth: z.number().positive().optional(),
  /** 伸到身子外面、会碰上柱子和墙板的部位：碰上了，身子往旁边让。 */
  feelers: z.array(z.strictObject({ bone: z.string(), radius: z.number().min(0) })).default([]),
  /** 高低差过了这么多的台沿不迈过去：人在另一层就跳，在同一层就贴着边走，米；不写自己爬。腿短的小怪要写。 */
  ledge: z.number().positive().optional(),
  /** 打斗时每个固定步都走：甩触手的招式几步并一步会慢半拍，判定过了尖子才到。 */
  everyStep: z.boolean().default(false),
  move: moverSchema,
  gait: gaitSchema.optional(),
  sway: swaySchema.optional(),
  life: z.array(lifeSchema).default([]),
  drag: z.array(dragSchema).default([]),
  recoil: z.array(recoilSchema).default([]),
  /** 身上哪几处不能插进地里。 */
  bumpers: bumpersSchema.optional(),
  /** 会搭到地上的手臂、钳子。 */
  layDown: z.array(layDownSchema).default([]),
  /** 身体吊在一条链子下面荡。 */
  suspension: suspensionSchema.optional(),
  /** 身体靠几条抓着东西的触腕吊着。 */
  support: supportSchema.optional(),
  /** 身体是一条长管子，沿着走过的路。 */
  spine: spineSchema.optional(),
  vitals: vitalsSchema,
  meters: z.record(z.string(), meterSchema).default({}),
  emitters: z.record(z.string(), emitter).default({}),
  slots: z.record(z.string(), slotRing).default({}),
});

export type CreatureConfig = z.output<typeof creatureSchema>;
export type SlotRing = z.output<typeof slotRing>;

/** 编译好的一种怪，同种的多只共用。 */
export interface CreatureDefinition {
  readonly path: string;
  readonly config: CreatureConfig;
  readonly rig: Rig;
  readonly motions: ReadonlyMap<string, Motion>;
  readonly behavior: BehaviorConfig;
}

/** 读配置并对着模型的骨架检查一遍：骨头、通道、动作名写错都在这里报出来。 */
export function loadDefinition(
  content: ContentLibrary,
  path: string,
  model: Pick<ModelAsset, 'name' | 'nodes'>,
): CreatureDefinition {
  const config = content.load(path, creatureSchema);
  const rig = new Rig(content.load(config.rig, rigSchema), new Skeleton(model));
  const motions = compileMotions(content.load(config.motions, motionsSchema), rig);
  const behavior = content.load(config.behavior, behaviorSchema);
  for (const [name, { posture, enter, emit }] of Object.entries(behavior.states)) {
    for (const motion of [posture, ...[enter ?? []].flat()]) {
      if (!motions.has(motion))
        throw new Error(`${config.behavior} 的状态 ${name} 用了不存在的动作 ${motion}`);
    }
    requireEmitters(config, Object.keys(emit), `${config.behavior} 的状态 ${name}`);
  }
  for (const [name, { emit }] of Object.entries(config.meters)) {
    requireEmitters(
      config,
      emit.map(({ emitter }) => emitter),
      `${path} 的 meter ${name}`,
    );
  }
  for (const [name, { config: motion }] of motions) {
    requireEmitters(
      config,
      motion.emit.map(({ emitter }) => emitter),
      `${config.motions} 的动作 ${name}`,
    );
    for (const { bone } of [...motion.hits, ...motion.warnings]) {
      if (bone !== undefined) rig.skeleton.match(bone);
    }
    for (const { gate } of [...motion.hits, ...motion.warnings, ...motion.emit]) {
      if (gate) rig.channels.indexOf(gate.channel);
    }
  }
  return { path, config, rig, motions, behavior };
}

function requireEmitters(config: CreatureConfig, names: readonly string[], where: string): void {
  const missing = names.filter((name) => !(name in config.emitters));
  if (missing.length > 0) throw new Error(`${where} 用了没登记的特效 ${missing.join('、')}`);
}

/** 跳上去挂着的怪，链子放多长算到位，占全长的比例。 */
const HOOKED = 0.9;

/** 挂着的时候，脚底比吊点低多少米。 */
export function hangingDrop({ config: { suspension }, rig }: CreatureDefinition): number {
  if (!suspension) return 0;
  const [first] = boneNames(rig.tentacles.get(suspension.tentacle)!);
  const socket = rig.skeleton.bindPosition[rig.skeleton.indexOf(first)][1];
  return socket + rig.max[rig.channels.indexOf(suspension.length)] * HOOKED;
}
