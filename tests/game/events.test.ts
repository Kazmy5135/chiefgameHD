import { describe, expect, it } from 'vitest';
import { World } from '../../src/engine/ecs/world.ts';
import { Game, GameEventLog, GameEventReader, type GameState } from '../../src/game/index.ts';

function play(world: World, events: GameEventLog): void {
  world.set(world.create(), Game, { state: {} as GameState, events });
}

describe('玩法的事件', () => {
  it('每个听的人各取各的，只取没取过的', () => {
    const world = new World();
    const events = new GameEventLog();
    const [ui, audio] = [new GameEventReader(), new GameEventReader()];
    expect(ui.read(world), '不在玩').toEqual([]);
    play(world, events);
    expect([ui.read(world), audio.read(world)]).toEqual([[], []]);
    events.push({ type: 'started' }, 0);
    expect(ui.read(world)).toHaveLength(1);
    events.push({ type: 'paused' }, 1);
    expect(ui.read(world).map(({ type }) => type)).toEqual(['paused']);
    expect(audio.read(world).map(({ type }) => type)).toEqual(['started', 'paused']);
    expect(ui.read(world)).toEqual([]);
  });

  it('重来换了世界里的东西，接着取不会漏也不会重', () => {
    const world = new World();
    const events = new GameEventLog();
    const reader = new GameEventReader();
    play(world, events);
    reader.read(world);
    events.push({ type: 'restarted' }, 9);
    world.clear();
    play(world, events);
    events.push({ type: 'started' }, 0);
    expect(reader.read(world).map(({ type }) => type)).toEqual(['restarted', 'started']);
  });

  it('攒得再多，每帧来取的也不会漏', () => {
    const events = new GameEventLog();
    let seen = 0;
    for (let i = 0; i < 5000; i++) {
      events.push({ type: 'started' }, i);
      if (i % 7 === 0) {
        const fresh = events.after(seen);
        expect(fresh[0].id).toBe(seen + 1);
        seen = events.latest;
      }
    }
  });
});
