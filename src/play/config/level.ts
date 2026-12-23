import { z } from 'zod';

const point = z.tuple([z.number(), z.number(), z.number()]);
const spot = z.tuple([z.number(), z.number()]);

/** 一片地方，俯看：一个圈，或者一个正着放的方框。 */
const zone = z.union([
  z.strictObject({ center: spot, radius: z.number().positive() }),
  z.strictObject({ min: spot, max: spot }),
]);
export type Zone = z.output<typeof zone>;

/** 过场的镜头。 */
const cutscene = z.strictObject({ position: point, target: point, fovY: z.number().positive() });
export type CutsceneConfig = z.output<typeof cutscene>;

const bossStage = z.enum(['legs', 'drag', 'hard', 'soft', 'dying']);

/** 写了的都要成立。 */
const condition = z.strictObject({
  /** 正在哪片地方里；去过哪片地方。 */
  inside: z.string().optional(),
  visited: z.string().optional(),
  /** 肩上扛着哪样；哪样掉在地上。 */
  carrying: z.string().optional(),
  dropped: z.string().optional(),
  /** 和 dropped 一起写：那件是扛过又掉的，还是刚割下来没扛过。 */
  wasLifted: z.boolean().optional(),
  boss: z.array(bossStage).optional(),
  /** 钩着 Boss。 */
  hooked: z.boolean().optional(),
  /** Boss 头一次拽下来没打死，已经爬回去挂好了。 */
  climbedBack: z.boolean().optional(),
  sky: z.array(z.enum(['clear', 'warning', 'rain'])).optional(),
  isSheltered: z.boolean().optional(),
  /** 离得近的有哪种怪，几米以内。 */
  near: z.strictObject({ creature: z.string(), distance: z.number() }).optional(),
  /** 旁边有能割的。 */
  canCarve: z.boolean().optional(),
  timeLeftBelow: z.number().optional(),
  elapsedAbove: z.number().optional(),
});
export type Condition = z.output<typeof condition>;

export const levelSchema = z.strictObject({
  scene: z.string(),
  /** 这一局的怪；场景里摆的那些只给参观看。 */
  encounter: z.string(),
  hunter: z.string(),
  /** 标题画面用哪个机位、停在一轮天气的第几秒。 */
  title: z.strictObject({ shot: z.string(), weather: z.number() }),
  /** 推门进来时一轮天气的第几秒。 */
  weatherAtStart: z.number(),
  start: z.strictObject({ position: point, facing: z.number() }),
  /** 进来的门：哪个实体放哪段动画，放到第几秒停；几秒后人开始走，走到哪交给玩家。 */
  gate: z.strictObject({
    entity: z.string(),
    clip: z.string(),
    seconds: z.number().positive(),
    /** 门扇的碰撞是单独的实体，开了就拿掉。 */
    leaf: z.string(),
    walkAt: z.number().min(0),
    walkTo: point,
    view: cutscene,
  }),
  /** 过秤：肉挂在 socket，按 hang 摆好，几秒后结账。 */
  scale: z.strictObject({
    entity: z.string(),
    clip: z.string(),
    seconds: z.number().positive(),
    socket: z.string(),
    hang: z.strictObject({ position: point, rotation: point }),
    /** 人站到哪、朝哪看着秤；facing 是度，0 朝 +Z。 */
    stand: z.strictObject({ position: point, facing: z.number() }),
    view: cutscene,
  }),
  /** 场景文件之外，开局另外放的东西。 */
  extras: z.array(z.strictObject({ prefab: z.string(), position: point.default([0, 0, 0]) })).default([]),
  /** 裂隙几秒塌；倒一次扣几秒。 */
  collapse: z.strictObject({ seconds: z.number().positive(), perDeath: z.number().min(0) }),
  zones: z.record(z.string(), zone),
  /** 走到 radius 米内就记住，倒地回到这里；facing 是度，0 朝 +Z。 */
  checkpoints: z.array(
    z.strictObject({ id: z.string(), position: point, facing: z.number(), radius: z.number().positive() }),
  ),
  /** 从上往下，第一条成立的决定现在是第几段、该干什么、往哪走。 */
  objectives: z.array(
    z.strictObject({
      stage: z.string(),
      objective: z.string(),
      /** 写 anchor 就指离人最近的铁座。 */
      waypoint: z.union([point, z.literal('anchor')]).optional(),
      /** 很久没进展时说哪句话；不写就不说。 */
      nudge: z.string().optional(),
      when: condition.default({}),
    }),
  ),
  /** 几秒没进展算卡住；离该去的地方近了 closer 米就算有进展。 */
  nudge: z.strictObject({ seconds: z.number().positive(), closer: z.number().positive() }),
  /** 说一次、教一次的话。 */
  cues: z.array(z.strictObject({ line: z.string().optional(), tip: z.string().optional(), when: condition })),
  rain: z.strictObject({
    /** 雨强到多少开始烫人，和天气里雨墙到的那一刻对上。 */
    threshold: z.number(),
    /** 下雨前几秒开始提醒人。 */
    warning: z.number().positive(),
    /** 刚淋上第一秒掉多少，之后每秒多少。 */
    first: z.number(),
    perSecond: z.number(),
    /** 雨停后几秒内，蹚水还烫，每秒多少。 */
    hotWater: z.strictObject({ seconds: z.number(), perSecond: z.number() }),
  }),
  deepWater: z.strictObject({ perSecond: z.number(), seconds: z.number() }),
  /** 每种怪：打它的伤害乘几（单人血少，就乘大）；钩子对它怎样；死了能割什么。 */
  creatures: z.record(
    z.string(),
    z.strictObject({
      damageFactor: z.number().positive().default(1),
      /** pull 拽过来，heavy 只钩得住。 */
      hook: z.enum(['pull', 'heavy']).default('heavy'),
      /** 拽的时候每秒几米、最多几秒；不写用钩子自己的。 */
      pull: z.strictObject({ speed: z.number().positive(), seconds: z.number().positive() }).optional(),
      /** 人走不进它身子多近，0 是能从底下钻。 */
      block: z.number().min(0).default(0),
      /** 头和身子占的几个球，跟着骨头走，镜头不钻进去；at 是骨头自己的坐标。 */
      bulk: z
        .array(z.strictObject({ bone: z.string(), at: point, radius: z.number().positive() }))
        .default([]),
      carve: z.array(z.strictObject({ good: z.string(), seconds: z.number().positive() })).default([]),
    }),
  ),
  boss: z.strictObject({
    creature: z.string(),
    limbsNeeded: z.number().int().positive(),
    /** 钢缆一圈画什么；每往上一圈抬多高、转多少度。 */
    loop: z.strictObject({ prefab: z.string(), rise: z.number(), turn: z.number() }),
    /** 锚点是场景里哪个实体，钢缆绕在哪个实体上。站在旁边多近、按住几秒一圈、几圈。 */
    /** view 是从这里拽它下来时镜头看哪。 */
    anchors: z.array(z.strictObject({ entity: z.string(), post: z.string(), view: cutscene })).min(1),
    anchorReach: z.number().positive(),
    secondsPerTurn: z.number().positive(),
    /** 第几次拽要绕几圈、第几次露出软处软几秒；次数比写的多就一直用最后一个。 */
    turns: z.array(z.number().int().positive()).min(1),
    softSeconds: z.array(z.number().positive()).min(1),
    /** 第几次拽下来血最多打到剩几成，打到了它就爬回去；0 是打得死。 */
    spares: z.array(z.number().min(0).lt(1)).min(1),
    /** 头一次爬回去以后，下一场雨最多等 seconds 秒，免得干等；天快走 pace 倍赶上。 */
    nextRain: z.strictObject({ seconds: z.number().positive(), pace: z.number().gt(1) }),
    /** 打它时放宽多少：人的血低于 mercyBelow 成、或者倒了 mercyAfterDowns 次以后它就手下留情，雨只烫平时的 rainShare 成，倒了回到 checkpoint。 */
    ease: z.strictObject({
      mercyBelow: z.number().min(0).max(1),
      mercyAfterDowns: z.number().int().positive(),
      rainShare: z.number().min(0).max(1),
      checkpoint: z.string(),
    }),
    /** 软的那一处叫什么。 */
    crown: z.string(),
    /** 软着的时候它撑起来，底下淋不到雨：听到哪个信号算撑稳了，身前多远，多大一圈。 */
    canopy: z.strictObject({
      signal: z.string(),
      ahead: z.number(),
      radius: z.number().positive(),
    }),
  }),
  /** 交货的地方。 */
  settle: z.strictObject({
    /** 在哪个区域里交货。 */
    inside: z.string(),
    /** 扛着它来才算办完；只有别的货，要按住 leaveSeconds 秒才收工，免得回来躲雨时误按。 */
    wants: z.string(),
    leaveSeconds: z.number().positive(),
  }),
  /** 自动试玩走的路，一段一段的折线。 */
  routes: z.record(z.string(), z.array(spot)).default({}),
});
export type LevelConfig = z.output<typeof levelSchema>;

const good = z.strictObject({
  price: z.number().positive(),
  isHeavy: z.boolean().default(false),
  /** 大件掉在地上时画什么，扛着、挂在秤上时画什么。 */
  prefab: z.string().optional(),
  carriedPrefab: z.string().optional(),
});
/** 货单。成色按淋了几秒雨算：[秒, 成色] 的折线。 */
export const goodsSchema = z.strictObject({
  spoiling: z.array(z.tuple([z.number(), z.number()])).min(2),
  goods: z.record(z.string(), good),
});
export type GoodsConfig = z.output<typeof goodsSchema>;

export function isInZone(zone: Zone, x: number, z: number): boolean {
  if ('center' in zone) return Math.hypot(x - zone.center[0], z - zone.center[1]) <= zone.radius;
  return x >= zone.min[0] && x <= zone.max[0] && z >= zone.min[1] && z <= zone.max[1];
}
