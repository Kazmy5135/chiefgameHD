import { defineRuntimeComponent, type World } from '#engine';
import type { GameEvent, GameEventLog } from './events.ts';
import type { GameState } from './state.ts';

export interface GameData {
  readonly state: GameState;
  readonly events: GameEventLog;
}

/** 世界里正在玩的这一局，全场一份。参观、看怪、截图时没有。 */
export const Game = defineRuntimeComponent<GameData>('Game');

/** 这一局此刻的情况；不在玩就没有。 */
export function gameState(world: World): GameState | undefined {
  return gameIn(world)?.state;
}

/**
 * 每帧取一次新事件。每个听的人自己留一个，互不影响；从第一次来取的时候开始算，之前的不补。
 *
 *   private readonly events = new GameEventReader();
 *   update({ world }) { for (const event of this.events.read(world)) if (event.type === 'hit') … }
 */
export class GameEventReader {
  private seen: number | undefined;

  read(world: World): readonly GameEvent[] {
    const events = gameIn(world)?.events;
    if (!events) return [];
    const records = this.seen === undefined ? [] : events.after(this.seen);
    this.seen = events.latest;
    return records.map(({ event }) => event);
  }
}

function gameIn(world: World): GameData | undefined {
  for (const [, game] of world.query(Game)) return game;
  return undefined;
}
