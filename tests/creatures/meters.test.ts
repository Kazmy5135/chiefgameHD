import { describe, expect, it } from 'vitest';
import { FIXED_STEP, Random } from '#engine';
import type { Situation } from '../../src/plugins/creatures/behavior/situation.ts';
import { FLAT_GROUND } from '../../src/plugins/creatures/creature/ground.ts';
import { quat, type Vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { BodySway } from '../../src/plugins/creatures/modules/bodySway.ts';
import { Gait } from '../../src/plugins/creatures/modules/gait.ts';
import { gaitSchema } from '../../src/plugins/creatures/modules/gaitSchema.ts';
import { meterSchema, Meters } from '../../src/plugins/creatures/modules/meters.ts';
import { ChannelLayout } from '../../src/plugins/creatures/rig/channels.ts';

const channels = new ChannelLayout(['needle', 'gate', 'wheel_l', 'wheel_r']);

function create(configs: Record<string, object>): Meters {
  const parsed = Object.entries(configs).map(([name, config]) => [name, meterSchema.parse(config)]);
  return new Meters(Object.fromEntries(parsed), channels, new Random(1));
}

/** 只凑够 Meters 会读的部分。 */
function situation(meters: Meters, rain: number, signals: string[] = []): Situation {
  const world = { rain, rainIn: rain > 0 ? 0 : 30 };
  return { actor: { meters }, world, memory: { signals: new Set(signals) }, dt: 0.5 } as unknown as Situation;
}

describe('会涨会落的量', () => {
  it('条件成立的几条流量加起来，停在范围里', () => {
    const meters = create({
      water: {
        range: [0, 10],
        start: 4,
        flow: [{ rate: 6, when: { rain: 'falling' } }, { rate: -1 }],
      },
    });
    meters.update(situation(meters, 1));
    expect(meters.read('water')).toBeCloseTo(6.5);
    meters.update(situation(meters, 0));
    expect(meters.read('water')).toBeCloseTo(6);
    for (let i = 0; i < 20; i++) meters.update(situation(meters, 1));
    expect(meters.read('water')).toBe(10);
  });

  it('一个量的条件能读另一个量；左侧自动生成右侧，信号名也换边', () => {
    const meters = create({
      valve_l: {
        on: [{ signal: 'hit:valve:valve_l', add: 0.5 }],
        drive: [
          {
            channel: 'wheel_l',
            curve: [
              [0, 0],
              [1, 720],
            ],
          },
        ],
      },
      leak: { range: [-9, 0], flow: [{ rate: -2, when: { meter: { name: 'valve_l', max: 0.9 } } }] },
    });
    meters.update(situation(meters, 0, ['hit:valve:valve_r']));
    expect([meters.read('valve_l'), meters.read('valve_r')]).toEqual([0, 0.5]);
    expect(meters.read('leak')).toBeCloseTo(-1);
    meters.set('valve_l', 1);
    meters.update(situation(meters, 0));
    expect(meters.read('leak')).toBeCloseTo(-1);
    const target = Float64Array.of(0, 0, 0, 0);
    meters.add(target);
    expect([...target]).toEqual([0, 0, 720, 360]);
  });

  it('按曲线驱动通道，by 决定放出来几成', () => {
    const drive = [
      {
        channel: 'needle',
        by: 'gate',
        curve: [
          [60, 0],
          [100, 1],
        ],
      },
    ];
    const meters = create({ pressure: { range: [0, 100], start: 80, drive } });
    const target = Float64Array.of(0.1, 0.5, 0, 0);
    meters.add(target);
    expect(target[0]).toBeCloseTo(0.1 + 0.5 * 0.5);
  });

  it('to 直接变成某个值；读不存在的量当场报错', () => {
    const meters = create({ pressure: { range: [0, 100], start: 100, on: [{ signal: 'burst', to: 30 }] } });
    meters.update(situation(meters, 0, ['burst']));
    expect(meters.read('pressure')).toBe(30);
    expect(() => meters.read('presure')).toThrow(/presure.*pressure/);
  });
});

describe('抬脚前挪重心', () => {
  const RESTS = { fl: [1, 0, 1], bl: [1, 0, -1], fr: [-1, 0, 1], br: [-1, 0, -1] };

  /** 往前走，记下左前脚离地那一刻身体已经往右挪了多少。 */
  const shiftAtLift = (anticipate: number): number => {
    const config = gaitSchema.parse({
      topSpeed: 2,
      period: [4, 4],
      duty: [0.86, 0.86],
      lift: [0.2, 0.2],
      settle: 0.1,
      stretch: 3,
      anticipate,
      jitter: { time: 0, place: 0 },
    });
    const phases = [0, 0.75, 0.5, 0.25];
    const feet = Object.entries(RESTS).map(([id, rest], i) => ({ id, rest, phase: phases[i] }));
    const gait = new Gait(feet, config, new Random(3));
    const sway = new BodySway({
      frequency: 1.5,
      damping: 0.9,
      footfall: 0,
      shift: 0.5,
      tilt: 0,
      brace: 0,
      lean: 0,
    });
    const root = {
      position: [0, 0, 0] as Vec3,
      rotation: quat.identity(),
      velocity: [0, 0, 0.6],
      yawRate: 0,
    };
    gait.reset(root, 1, FLAT_GROUND);
    const shifts: number[] = [];
    let swinging = true;
    for (let i = 0; i < 60 * 16; i++) {
      root.position[2] += root.velocity[2] * FIXED_STEP;
      const footfalls = gait.update(root, 1, FLAT_GROUND, FIXED_STEP);
      sway.update(root, gait.feet, footfalls, FIXED_STEP);
      const lifted = gait.feet[0].swing !== undefined;
      if (lifted && !swinging) shifts.push(-sway.offsets[0]);
      swinging = lifted;
    }
    return shifts.at(-1)!;
  };

  it('写了 anticipate，脚离地时重心已经在对侧；不写就还没动', () => {
    expect(shiftAtLift(0.6)).toBeGreaterThan(0.08);
    expect(shiftAtLift(0.6)).toBeGreaterThan(shiftAtLift(0) + 0.05);
  });
});
