import type { GameEvent } from './events.ts';
import type { GameState } from './state.ts';

/** 界面能对这一局做的事。锁鼠标、Esc、设置都归界面。 */
export interface GameControls {
  readonly state: GameState;
  /** 从上次来取到现在发生的事，每帧取一次。 */
  takeEvents(): readonly GameEvent[];
  /** 推门进去。 */
  start(): void;
  pause(): void;
  resume(): void;
  /** 从头再来，直接开玩，不刷新网页。 */
  restart(): Promise<void>;
  /** 这一趟不算，回标题。 */
  leave(): Promise<void>;
}

/** 界面的入口做成这样：建好 DOM，之后每帧画完调一次 refresh，秒是真实时间，停着也走。 */
export interface GameUi {
  refresh(elapsed: number): void;
}
export type CreateGameUi = (host: HTMLElement, controls: GameControls) => GameUi;
