import type { Entity } from '#engine';

/** 世界坐标，米。玩法每个固定步原地改写，要留到以后用的自己抄一份。 */
export type Position = readonly [number, number, number];

/** 整局走到哪了。title 停在标题；settled 是结账画面，输赢都到这里。 */
export type GameMode = 'title' | 'playing' | 'paused' | 'settled';

export type Gait = 'stand' | 'walk' | 'run';

/**
 * 正在做的一个动作；走跑、扛着走不算。名字和 content/hunters/<谁>/actions.json 里的一样，秒数也以那张表为准。
 *
 * | 名字 | 是什么 |
 * | :-- | :-- |
 * | `swing_1` `swing_2` `swing_3` | 三连锤 |
 * | `charge` `smash` | 按住蓄力，一直循环；松手砸下去 |
 * | `hook_throw` `hook_pull` | 甩出钩子；钩住了往回拽 |
 * | `roll` | 翻滚，朝 facing 滚 |
 * | `carry_lift` `carry_drop` | 扛起来；放下 |
 * | `hurt_light` `hurt_heavy` | 挨打 |
 * | `knockdown` `get_up` | 倒地，停在最后一帧；爬起来 |
 * | `climb_out` | 从深水爬回来 |
 */
export type ActionName =
  | 'none'
  | 'swing_1'
  | 'swing_2'
  | 'swing_3'
  | 'charge'
  | 'smash'
  | 'hook_throw'
  | 'hook_pull'
  | 'roll'
  | 'carry_lift'
  | 'carry_drop'
  | 'hurt_light'
  | 'hurt_heavy'
  | 'knockdown'
  | 'get_up'
  | 'climb_out';

export interface ActionState {
  readonly name: ActionName;
  /** 每开始一个动作加一。同名动作接着来一次，靠它看出来。 */
  readonly id: number;
  /** 做了几秒，顿帧时停住；循环的和停在最后一帧的也一直往上走。 */
  readonly elapsed: number;
}

/** 按住 E 正在干的活；松手就没有。 */
export interface WorkState {
  readonly kind: 'carve' | 'valve' | 'wind';
  /** 0–1。 */
  readonly progress: number;
  /** 手该放在哪：肉、手轮、铁座。 */
  readonly grip: Position;
}

export interface HookState {
  /** idle 在手里，flying 飞出去，latched 钩住了，returning 往回收。 */
  readonly phase: 'idle' | 'flying' | 'latched' | 'returning';
  /** 钩尖在哪；idle 时没有意义，钩子跟着左手走。 */
  readonly tip: Position;
  /** 钩住的怪；钩在铁锚上时没有。 */
  readonly target: Entity | undefined;
  /** 准星对着的东西钩得到。 */
  readonly canReach: boolean;
  /** 还要几秒才能再甩，和一共几秒。 */
  readonly cooldown: number;
  readonly cooldownTotal: number;
}

export interface HunterState {
  /** 人在场景里的实体，脚底在原点，正前方 +Z。模型、特效挂它底下。 */
  readonly entity: Entity;
  readonly position: Position;
  readonly velocity: Position;
  /** 身子朝哪，绕 +Y 的弧度，0 朝 +Z。 */
  readonly facing: number;
  /** 镜头朝哪，弧度：yaw 同 facing 的约定，pitch 往上为正。 */
  readonly aim: { readonly yaw: number; readonly pitch: number };
  readonly health: number;
  readonly healthMax: number;
  readonly locomotion: {
    readonly gait: Gait;
    /** 水平速度，米/秒。 */
    readonly speed: number;
    /** 往身子的右边、前边各走多快，米/秒；横走、倒退靠它分。 */
    readonly right: number;
    readonly forward: number;
    readonly isWading: boolean;
    readonly isGrounded: boolean;
  };
  readonly action: ActionState;
  readonly work: WorkState | undefined;
  /** 被抓在空中，自己动不了。 */
  readonly isHeld: boolean;
  /** 要盯着看的位置：准星对着的怪、打过来的怪；没有就看前面。 */
  readonly lookAt: Position | undefined;
  /** 蓄力蓄了几成，0–1。 */
  readonly charge: number;
  readonly hook: HookState;
  /** 累不累，0–1：跑、抡、扛着往上加，歇着往下掉。只给动作用，不影响打。 */
  readonly fatigue: number;
  /** 肩上扛着的货；没扛就没有。 */
  readonly carrying: Good | undefined;
  /** 正在淋沸雨，在掉血。 */
  readonly isScalded: boolean;
  readonly isSheltered: boolean;
  /** 滚着、刚爬起来，打不着。 */
  readonly isInvulnerable: boolean;
}

/** 一件能卖钱的东西。 */
export interface Good {
  /** 货单里的编号，如 `king_arm`，价钱在 content/goods.json。 */
  readonly kind: string;
  /** 成色，1 是刚割下来，淋雨往下掉，0 报废。 */
  readonly quality: number;
  /** 照现在的成色值多少钱。 */
  readonly price: number;
  /** 扛在肩上的大件；小件割下来就进箱子，不会丢、不淋雨。 */
  readonly isHeavy: boolean;
}

/** 离得近能互动的东西；没有就不显示提示。键总是 E。 */
export interface Prompt {
  /** 做什么。 */
  readonly verb: 'carve' | 'lift' | 'drop' | 'valve' | 'wind' | 'settle' | 'leave';
  /** 要按住的，做到几成，0–1；按一下就行的没有。 */
  readonly progress: number | undefined;
  readonly position: Position;
}

export interface BossState {
  readonly entity: Entity;
  readonly health: number;
  readonly healthMax: number;
  /** 支撑腕断了几条，断几条才能拽下来。 */
  readonly limbs: { readonly severed: number; readonly needed: number };
  /** legs 先断腕，drag 能拽了，hard 摔下来了、神经冠还硬，soft 软了，dying 死了。 */
  readonly stage: 'legs' | 'drag' | 'hard' | 'soft' | 'dying';
  /** 神经冠还会软几秒，和一共几秒；没软是 0。 */
  readonly softLeft: number;
  readonly softTotal: number;
  /** 瘫在地上时，它的腕和头冠罩出来的一小块干地，站进去淋不到雨；没瘫着就没有。 */
  readonly dryPatch: { readonly center: Position; readonly radius: number } | undefined;
  /** 钢缆绕了几圈，绕几圈拽得动。 */
  readonly cable: { readonly turns: number; readonly needed: number };
}

export interface SkyState {
  /** 一轮天气的第几秒。 */
  readonly phase: number;
  /** clear 晴，warning 雨前几秒，rain 在下。 */
  readonly stage: 'clear' | 'warning' | 'rain';
  /** 还有几秒开始下；正在下是 0。 */
  readonly rainIn: number;
  /** 还有几秒停；没在下是 0。 */
  readonly clearIn: number;
  /** 这一段晴天或这一场雨一共几秒。 */
  readonly duration: number;
}

export interface Settlement {
  /** delivered 主触腕扛回来了；collapsed 裂隙塌了，算输。 */
  readonly outcome: 'delivered' | 'collapsed';
  readonly goods: readonly Good[];
  readonly total: number;
  readonly deaths: number;
  /** 从推门到结账，秒。 */
  readonly seconds: number;
}

/** 一局此刻的全部情况。只有玩法写，界面、声音、动作、特效都只读。 */
export interface GameState {
  readonly mode: GameMode;
  /** 第几段，编号在关卡配置里：`gate`、`walkway`、`route`、`king`、`haul`、`ledger`。 */
  readonly stage: string;
  /** 现在该干什么，文案的编号，如 `break_legs`。 */
  readonly objective: string;
  /** 要去的地方；没有就不指。 */
  readonly waypoint: Position | undefined;
  /** 裂隙还有几秒塌。 */
  readonly timeLeft: number;
  /** 玩了几秒，停着不算。 */
  readonly elapsed: number;
  readonly deaths: number;
  /** 已经到手的，不含肩上扛着的。 */
  readonly goods: readonly Good[];
  readonly money: number;
  readonly hunter: HunterState;
  readonly boss: BossState | undefined;
  readonly sky: SkyState;
  readonly prompt: Prompt | undefined;
  /** 只在 settled 时有。 */
  readonly settlement: Settlement | undefined;
  /** 镜头此刻在哪、朝哪；声音的左右远近用。 */
  readonly camera: { readonly position: Position; readonly forward: Position };
  /** 时间走多快，1 是平常；打中的一顿会变小。声音不要跟着变慢。 */
  readonly timeScale: number;
}
