import type { World } from '#engine';
import type { GameEvent, GameState } from '#game';
import type { Nozzles } from './nozzles.ts';

/** 这一帧的玩法。 */
export interface Moment {
  readonly world: World;
  readonly game: GameState;
  readonly events: readonly GameEvent[];
  readonly nozzles: Nozzles;
  readonly dt: number;
}

/** 看着玩法放特效的一段逻辑；要记住东西的自己存。新加一类反应就写一个，列进 gameplaySystem.ts。 */
export interface Reaction {
  update(moment: Moment): void;
}

/** 从 from 往 to 靠，time 秒走完全程。 */
export function approach(from: number, to: number, seconds: number, dt: number): number {
  const step = dt / seconds;
  return from + Math.min(Math.max(to - from, -step), step);
}
