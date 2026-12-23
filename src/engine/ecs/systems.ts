import type { Levels } from '../scene/levels.ts';
import type { Weather } from '../weather/weather.ts';
import type { World } from './world.ts';

/**
 * 每帧的阶段，按此顺序执行：
 *   fixed      固定 1/60 秒一步，可能一帧跑 0–5 次：行为、位移、碰撞、伤害
 *   animation  推进动画、混合姿态
 *   procedural 动画之后改骨骼：IK、触腕链、看向目标
 *   late       变换层级、蒙皮矩阵、相机，之后数据交给渲染
 */
export const SYSTEM_PHASES = ['fixed', 'animation', 'procedural', 'late'] as const;
export type SystemPhase = (typeof SYSTEM_PHASES)[number];

export interface SystemContext {
  readonly world: World;
  readonly weather: Weather;
  readonly levels: Levels;
  /** 这一步推进的秒数；fixed 阶段恒为 1/60。 */
  readonly dt: number;
  /** 模拟时间，秒。 */
  readonly time: number;
  /** 画面在两个固定步之间的位置，0–1。 */
  readonly alpha: number;
}

export interface System {
  readonly name: string;
  readonly phase: SystemPhase;
  update(context: SystemContext): void;
}

/** 同一阶段内按登记顺序执行。 */
export class SystemScheduler {
  private readonly systems: Record<SystemPhase, System[]> = {
    fixed: [],
    animation: [],
    procedural: [],
    late: [],
  };

  add(system: System): void {
    this.systems[system.phase].push(system);
  }

  run(phase: SystemPhase, context: SystemContext): void {
    for (const system of this.systems[phase]) system.update(context);
  }
}
