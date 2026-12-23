import { z } from 'zod';

const window = z.tuple([z.number().min(0), z.number().positive()]);

/** 一个动作的秒数。表归主角动作那边，姿势和判定都照它。 */
const action = z.strictObject({
  duration: z.number().positive(),
  /** 循环着做，要靠别的动作接走。 */
  loop: z.boolean().default(false),
  /** 打得中的那一段。 */
  hit: window.optional(),
  /** 从几秒起能接下一招；从几秒起能被翻滚、走动打断。不写就要做完。 */
  next: z.number().optional(),
  cancel: z.number().optional(),
  /** 能跟着镜头转身的那一段。 */
  turn: window.optional(),
  /** 钩子脱手、东西放下的时刻；扛上肩的时刻。 */
  release: z.number().optional(),
  grab: z.number().optional(),
  /** 打不着的那一段。 */
  safe: window.optional(),
  /** 只动上半身，腿照常走。 */
  upper: z.boolean().default(false),
  /** 自己带的位移，朝前为正，米/秒。 */
  move: z.array(z.strictObject({ from: z.number(), to: z.number(), speed: z.number() })).default([]),
});
export type ActionTiming = z.output<typeof action>;

export const ACTION_NAMES = [
  'swing_1',
  'swing_2',
  'swing_3',
  'charge',
  'smash',
  'hook_throw',
  'hook_pull',
  'roll',
  'carry_lift',
  'carry_drop',
  'hurt_light',
  'hurt_heavy',
  'knockdown',
  'get_up',
  'climb_out',
] as const;
export const actionsSchema = z.record(z.enum(ACTION_NAMES), action);
export type ActionTable = z.output<typeof actionsSchema>;

/** 一锤的分量。 */
const blow = z.strictObject({
  damage: z.number().positive(),
  impact: z.number().positive(),
  /** 够得着多远、左右各多宽（度），从人的中心算。 */
  reach: z.number().positive(),
  arc: z.number().positive(),
  /** 打中时顿多久，秒；镜头推多重，0–1。 */
  hitStop: z.number().min(0),
  kick: z.number().min(0),
});
export type Blow = z.output<typeof blow>;

export const hunterSchema = z.strictObject({
  /** 身体的预制体。 */
  body: z.string(),
  /** 扛东西的挂点，身子模型里的节点名。 */
  shoulder: z.string(),
  actions: z.string(),
  health: z.number().positive(),
  radius: z.number().positive(),
  height: z.number().positive(),
  move: z.strictObject({
    walk: z.number().positive(),
    run: z.number().positive(),
    /** 扛着大件。 */
    laden: z.number().positive(),
    /** 蹚水乘这个。 */
    wading: z.number().positive(),
    /** 蓄力、甩钩时还能走，乘这个。 */
    busy: z.number().positive(),
    /** 跟上想要的速度，1/秒；转身，弧度/秒。 */
    response: z.number().positive(),
    turn: z.number().positive(),
  }),
  hammer: z.strictObject({
    swings: z.tuple([blow, blow, blow]),
    /** 按住多久才算蓄力；蓄满要多久；没蓄满的伤害从几成起。 */
    holdAfter: z.number().positive(),
    fullAfter: z.number().positive(),
    weakest: z.number().positive(),
    smash: blow,
    /** 这么近、偏这么多度以内有怪，出手时自己转过去。 */
    assist: z.strictObject({ distance: z.number(), angle: z.number() }),
  }),
  hook: z.strictObject({
    range: z.number().positive(),
    speed: z.number().positive(),
    cooldown: z.number().positive(),
    damage: z.number().min(0),
    impact: z.number().min(0),
    /** 准星偏多少度以内也算对准了。 */
    assist: z.number().positive(),
    /** 把轻的拽到身前多远、多快；钩住重的能连多久。 */
    pullTo: z.number().positive(),
    pullSpeed: z.number().positive(),
    /** 最多拽这么久，卡住了就算了，秒。 */
    pullSeconds: z.number().positive(),
    holdSeconds: z.number().positive(),
    /** 钩着能绕锚点的大家伙时，钢缆能放多长。 */
    cable: z.number().positive(),
  }),
  hurt: z.strictObject({
    /** 一下不少于这么多就是重的：打断动作、扛着的掉下来。 */
    heavy: z.number().positive(),
    /** 挨完重的多久之内打不着；爬起来以后多久。 */
    grace: z.number().min(0),
    /** 被抓起来甩出去，从脱手算起多久之内打不着：落地、爬起来都不再挨打。 */
    thrownGrace: z.number().min(0),
    respawnGrace: z.number().min(0),
    /** 倒下后几秒回到存取点。 */
    downSeconds: z.number().positive(),
  }),
});
export type HunterConfig = z.output<typeof hunterSchema>;
