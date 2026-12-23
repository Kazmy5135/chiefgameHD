import type { Vec3 } from '../creatures/kit.ts';

/** 正在做的一次性动作。秒数由玩法推进，顿帧时停住，姿态就跟着停。 */
export interface ActionState {
  readonly name: string;
  readonly time: number;
  /** 第几次出招；同一招连出时靠它分清。 */
  readonly serial: number;
}

/** 动作要知道的全部。只读，不改。 */
export interface HunterState {
  /** 脚底，世界坐标。 */
  readonly position: Readonly<Vec3>;
  /** 弧度，0 朝 +Z，正值转向 +X。 */
  readonly yaw: number;
  /** 世界坐标，米/秒。 */
  readonly velocity: Readonly<Vec3>;
  readonly action: ActionState | undefined;
  /** 手上在干什么，对应总表的 postures。 */
  readonly posture: string;
  /** 淋着雨、累，0–1。 */
  readonly wet: number;
  readonly tired: number;
  /** 盯着哪看。 */
  readonly focus: Readonly<Vec3> | undefined;
  /** 瞄多高，弧度，往上为正；甩钩时上身跟着。 */
  readonly aimPitch: number;
  /** 钩子甩出去了，手上不画。 */
  readonly hookOut: boolean;
  /** 左右手该握住的地方，世界坐标。 */
  readonly handles: { readonly l?: Readonly<Vec3>; readonly r?: Readonly<Vec3> };
}
