import { describe, expect, it } from 'vitest';
import { Name, Solid } from '../../src/engine/index.ts';
import { PlayBench } from '../../tools/play/bench.ts';

function empty(): PlayBench {
  return new PlayBench({ creatures: () => false });
}

describe('一局的头和尾', () => {
  it('推门：人自己走出来，门扇不再挡路，镜头交回', () => {
    const play = empty();
    play.session.start(play.weather, play.time);
    play.run(0.5, undefined, () => (play.controls.intent.forward = -1));
    expect(play.session.view).toBeDefined();
    expect(play.state.hunter.position[2]).toBeCloseTo(25.1, 1);
    expect(play.run(8, () => play.session.view === undefined)).toBe(true);
    expect(play.state.hunter.position[2]).toBeLessThan(22);
    const leaf = [...play.world.query(Name)].find(([, name]) => name === 'rift_gate_leaf')!;
    expect(play.world.get(leaf[0], Solid)).toBeUndefined();
  });

  it('扛着主触腕交货：先过秤，再结账；中途掉过雨的掉价', () => {
    const play = empty();
    play.start();
    const { cargo } = play.session['parts']!;
    cargo.gain('king_arm', play.state.hunter.position);
    play.controls.press('use');
    expect(play.run(2, () => play.state.hunter.carrying !== undefined)).toBe(true);
    cargo.carried!.soaked = 6;
    // 走开再回来：放下和交货同一个键，在交货的地方是交货
    play.run(1.8);
    play.controls.press('use');
    expect(play.run(1, () => play.session.view !== undefined)).toBe(true);
    expect(play.state.mode).toBe('playing');
    expect(play.run(4, () => play.state.mode === 'settled')).toBe(true);
    expect(play.state.settlement).toMatchObject({ outcome: 'delivered', total: 840 });
  });

  it('没扛主触腕时按一下不收工，按住才收', () => {
    const play = empty();
    play.start();
    play.session['parts']!.cargo.gain('crab_fat', play.state.hunter.position);
    play.controls.press('use');
    play.run(1);
    expect(play.state.prompt?.verb).toBe('leave');
    expect(play.state.mode).toBe('playing');
    play.controls.intent.isUseHeld = true;
    expect(play.run(6, () => play.state.mode === 'settled')).toBe(true);
    expect(play.state.settlement).toMatchObject({ outcome: 'delivered', total: 90 });
  });

  it('时间到了没回来，货不算钱', () => {
    const play = empty();
    play.start();
    const { cargo, director } = play.session['parts']!;
    cargo.gain('crab_fat', play.state.hunter.position);
    director.timeLeft = 0.5;
    expect(play.run(1, () => play.state.mode === 'settled')).toBe(true);
    expect(play.state.settlement).toMatchObject({ outcome: 'collapsed', total: 0 });
  });

  it('倒下那一下正好扣光时间，先报倒下，同一步就结账', () => {
    const play = empty();
    play.start();
    const { director, wounds } = play.session['parts']!;
    [director.timeLeft, wounds.health] = [0, 0];
    play.run(0.1);
    expect(play.events('down')).toHaveLength(1);
    expect(play.state.settlement).toMatchObject({ outcome: 'collapsed', deaths: 1 });
  });

  it('主触腕刚割下来写「扛起」，扛过再放下才写「掉了」', () => {
    const play = empty();
    play.start();
    play.teleport(3.2, -3);
    play.session['parts']!.cargo.gain('king_arm', play.state.hunter.position);
    play.run(0.2);
    expect(play.state.objective).toBe('lift_arm');
    expect(play.state.waypoint).toBeDefined();
    play.controls.press('use');
    expect(play.run(2, () => play.state.objective === 'carry_home')).toBe(true);
    play.run(1.8);
    play.session['parts']!.cargo.putDown();
    play.run(0.2);
    expect(play.state.objective).toBe('pick_up');
  });

  it('绕缆时指着离人最近的铁座，站在中间不来回跳', () => {
    const play = new PlayBench();
    play.start();
    const { boss } = play.session['parts']!;
    Object.defineProperty(boss, 'current', { value: 'drag' });
    const { hook } = play.session['parts']!;
    Object.defineProperty(hook, 'latched', { value: { isBoss: true } });
    const [east, west] = boss.anchors.map(({ position }) => position);
    const pointedFrom = (x: number, z: number): unknown => {
      play.teleport(x, z);
      play.run(0.05);
      expect(play.state.objective).toBe('wind_king');
      return play.state.waypoint;
    };
    expect(pointedFrom(west[0] + 3, west[2])).toEqual(west);
    expect(pointedFrom((east[0] + west[0]) / 2 + 0.5, west[2])).toEqual(west);
    expect(pointedFrom(east[0] - 3, east[2])).toEqual(east);
  });
});
