import { describe, expect, it } from 'vitest';
import { yawTo } from '../../src/play/math.ts';
import { PlayBench } from '../../tools/play/bench.ts';

function bench(options: ConstructorParameters<typeof PlayBench>[0] = { creatures: () => false }): PlayBench {
  const play = new PlayBench(options);
  play.start();
  return play;
}

/** 朝一处走，直到走到或者超时。 */
function goTo(play: PlayBench, x: number, z: number, seconds = 30, isRunning = false): boolean {
  const { intent } = play.controls;
  const { position } = play.state.hunter;
  const steer = (): void => {
    intent.yaw = yawTo(position, [x, 0, z]);
    Object.assign(intent, { forward: 1, isRunning });
  };
  const arrived = play.run(seconds, () => Math.hypot(position[0] - x, position[2] - z) < 0.4, steer);
  Object.assign(intent, { forward: 0, isRunning: false });
  return arrived;
}

describe('走跑翻滚', () => {
  it.each(['to_king', 'long_way'])('%s 从头走到尾，不卡、不掉水', (name) => {
    const play = bench();
    for (const [x, z] of play.session.level.routes[name]) {
      // 只看走不走得通，不让雨淋死
      play.session.control['parts'].wounds.health = 150;
      const at = play.state.hunter.position.map((value) => value.toFixed(1)).join(', ');
      expect(goTo(play, x, z, 25), `去 (${x}, ${z}) 走到 (${at}) 卡住了`).toBe(true);
    }
    expect(play.events('fell_in')).toHaveLength(0);
  });

  it('走 3 米每秒，跑 4.8；0.15 秒内起步过半', () => {
    const play = bench();
    play.teleport(4, 5, Math.PI);
    play.controls.intent.forward = 1;
    play.run(0.15);
    expect(play.state.hunter.locomotion.speed).toBeGreaterThan(1.5);
    play.run(0.6);
    expect(play.state.hunter.locomotion.speed).toBeCloseTo(3, 1);
    expect(play.state.hunter.locomotion.gait).toBe('walk');
    play.controls.intent.isRunning = true;
    play.run(0.6);
    expect(play.state.hunter.locomotion.speed).toBeCloseTo(4.8, 1);
    expect(play.events('footstep').length).toBeGreaterThan(1);
  });

  it('往栈道边上跑、滚都不会掉下去，被打飞会；掉下去扣血，自己爬回来', () => {
    const play = bench();
    play.teleport(4.2, 5, -Math.PI / 2);
    Object.assign(play.controls.intent, { forward: 1, isRunning: true });
    play.run(2);
    play.controls.press('roll');
    play.run(2);
    expect(play.events('fell_in')).toHaveLength(0);
    play.session.body.push([-9, 2, 0]);
    play.run(4);
    expect(play.events('fell_in').length).toBeGreaterThan(0);
    expect(play.events('climbed_out').length).toBeGreaterThan(0);
    expect(play.state.hunter.health).toBeLessThan(150);
    expect(play.state.hunter.position[1]).toBeGreaterThan(0.4);
  });

  it('穿不过柱子和墙', () => {
    const play = bench();
    play.teleport(5.6, 22, 0);
    for (const [x, z] of [
      [2.8, 19.7],
      [8.4, 24.3],
    ] as const) {
      goTo(play, x, z, 3, true);
      const { position } = play.state.hunter;
      expect(Math.hypot(position[0] - x, position[2] - z)).toBeGreaterThan(0.4);
    }
  });
});

describe('雨', () => {
  it('露天掉血，屋檐下不掉；淋死回到屋檐，扣两分钟', () => {
    const play = bench();
    play.run(48);
    expect(play.state.sky.stage).toBe('warning');
    play.run(12);
    expect(play.state.sky.stage).toBe('rain');
    expect(play.state.hunter.isSheltered).toBe(true);
    expect(play.state.hunter.health).toBe(150);
    play.teleport(4.2, 5);
    play.run(3);
    expect(play.state.hunter.isScalded).toBe(true);
    expect(play.state.hunter.health).toBeLessThan(140);
    play.session.control['parts'].wounds.health = 10;
    const { timeLeft } = play.state;
    play.run(5.5);
    expect(play.state.deaths).toBe(1);
    expect(timeLeft - play.state.timeLeft).toBeGreaterThan(120);
    expect(play.state.hunter.health).toBe(150);
    expect(play.state.hunter.isSheltered).toBe(true);
    expect(play.events('rain').map(({ stage }) => stage)).toEqual(['warning', 'start']);
  });

  it('一局 20 分钟，到点算输', () => {
    const play = bench();
    play.session['current'].director.timeLeft = 1;
    play.run(2);
    expect(play.state.mode).toBe('settled');
    expect(play.state.settlement).toMatchObject({ outcome: 'collapsed', total: 0 });
  });
});
