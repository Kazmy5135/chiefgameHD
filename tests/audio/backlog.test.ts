import { expect, it } from 'vitest';
import type { GameEvent } from '../../src/game/index.ts';
import { Backlog } from '../../src/plugins/audio/backlog.ts';

const state = (entity: number, name: string): GameEvent => ({
  type: 'creature',
  entity: entity as never,
  creature: 'stoker',
  event: 'state',
  name,
  position: [0, 0, 0],
  strength: 1,
});
const step: GameEvent = {
  type: 'footstep',
  position: [0, 0, 0],
  surface: 'wood',
  isRunning: false,
  isLaden: false,
};

it('能出声以前的事：补开门声和每只怪最后的状态，过去的脚步不补，只补一次', () => {
  const backlog = new Backlog();
  backlog.add([{ type: 'started' }, state(1, 'sleep'), step]);
  backlog.add([state(1, 'wake'), state(2, 'sleep')]);
  expect(backlog.take()).toEqual([{ type: 'started' }, state(1, 'wake'), state(2, 'sleep')]);
  expect(backlog.take()).toEqual([]);
});
