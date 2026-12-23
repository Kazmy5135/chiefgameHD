import type { Random } from '#engine';
import type { Mover, MoveIntent } from '../creature/mover.ts';
import type { Slot, SlotBoard } from '../creature/slots.ts';
import type { Surroundings, Target } from '../creature/surroundings.ts';
import type { Vitals } from '../combat/vitals.ts';
import type { Meters } from '../modules/meters.ts';
import type { Pacing } from './pacing.ts';
import type { MotionPlayer } from '../motion/motionPlayer.ts';

/** 行为能碰到的怪物部分。 */
export interface Actor {
  readonly id: number;
  readonly mover: Mover;
  readonly player: MotionPlayer;
  readonly vitals: Vitals;
  /** 雨里连着淋了多少秒。 */
  readonly soaked: number;
  readonly meters: Meters;
  /** 占地半径，米。 */
  readonly radius: number;
  /** 身子中心离柱子和墙至少多远，米。 */
  readonly girth: number;
  /** 刚从墙里、管子里钻出来，身子还有一截在里面。 */
  readonly emerging: boolean;
  /** 高低差过了这么多就跳或绕，米；不写自己爬。 */
  readonly ledge: number | undefined;
}

/** 状态之间要记住的东西。 */
export interface Memory {
  /** 当前状态和待了多久。 */
  state: string;
  stateTime: number;
  /** 这一步发生的事：动作信号、挨打、破防、死亡。 */
  signals: ReadonlySet<string>;
  /** 状态名（或组名）到还要等几秒才能再用。 */
  readonly cooldowns: Map<string, number>;
  /** 离开每个状态以后，又出过几招（进过几个带 attack 标记的状态）。 */
  readonly attacksSince: Map<string, number>;
  /** 移动类活动说自己到了。 */
  arrived: boolean;
  /** 进这个状态以来掉了多少血。 */
  damageTaken: number;
  /** 打算去或正待着的位置。 */
  slot: Slot | undefined;
}

/** 场上另一只怪，够判断要不要配合就行。 */
export interface Peer {
  readonly id: number;
  readonly mover: Mover;
  readonly tags: readonly string[];
}

/** 条件和活动每一步看到的全部情况。 */
export interface Situation {
  readonly actor: Actor;
  readonly memory: Memory;
  readonly world: Surroundings;
  readonly slots: SlotBoard;
  /** 场上全部的怪，包括自己。 */
  readonly peers: readonly Peer[];
  /** 轮到谁出手；没有就不用排队。 */
  readonly pacing?: Pacing | undefined;
  readonly target: Target | undefined;
  readonly random: Random;
  readonly dt: number;
}

export const STAY: MoveIntent = { velocity: [0, 0, 0] };

/** 状态里持续在做的事：决定往哪走、朝哪看。 */
export interface Activity {
  enter?(situation: Situation): void;
  update(situation: Situation): MoveIntent;
}
