import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '#engine';
import type { Ground } from '../../src/plugins/creatures/creature/ground.ts';
import type { SlotPose } from '../../src/plugins/creatures/creature/slots.ts';
import type { Box } from '../../src/plugins/creatures/creature/surroundings.ts';
import { hopAhead, keepLevel } from '../../src/plugins/creatures/creature/ledges.ts';
import { keepOut, reachable } from '../../src/plugins/creatures/creature/obstacles.ts';
import { horizontalDistance, UP, type Vec3 } from '../../src/plugins/creatures/math/vector.ts';
import type { Scene } from '../../tools/creatures/scenes.ts';
import { Stage } from '../../tools/creatures/stage.ts';

const POST: Box = { min: [-0.15, 0, 1.85], max: [0.15, 3, 2.15] };
const WALL: Box = { min: [-4, 0, -0.1], max: [4, 3, 0.1] };
const GIRTH = 0.5;

function walk(from: Vec3, velocity: Vec3, seconds: number, solids: readonly Box[]): Vec3[] {
  const position = [...from];
  return Array.from({ length: Math.round(seconds / FIXED_STEP) }, () => {
    position.forEach((_, axis) => (position[axis] += velocity[axis] * FIXED_STEP));
    keepOut(position, GIRTH, solids);
    return [...position];
  });
}

/** 藏处高、没有横梁可挪，或在墙里头。 */
function haunt(kind: string, pose: SlotPose, solids: readonly Box[] = []): Scene {
  return { outlines: [], slot: kind, slots: [{ kind, pose }], solids };
}

describe('柱子和墙', () => {
  it('撞上柱子，不进去，从旁边绕过去', () => {
    const track = walk([0.1, 0, 0], [0, 0, 3], 2.5, [POST]);
    const nearest = Math.min(...track.map((point) => horizontalDistance(point, [0, 0, 2])));
    expect(nearest).toBeGreaterThan(GIRTH);
    expect(track.at(-1)![2]).toBeGreaterThan(4);
  });

  it('斜着走到墙边，贴着墙滑，不翻过去', () => {
    const last = walk([0, 0, -2], [1, 0, 3], 2, [WALL]).at(-1)!;
    expect(last[2]).toBeCloseTo(-0.1 - GIRTH, 1);
    expect(last[0]).toBeCloseTo(2, 1);
  });

  it('矮台子迈得过去，头顶上的不挡路', () => {
    const [step, beam]: Box[] = [
      { min: [-1, -0.2, 1], max: [1, 0.05, 3] },
      { min: [-1, 2.5, 1], max: [1, 3, 3] },
    ];
    expect(walk([0, 0, 0], [0, 0, 3], 1, [step, beam]).at(-1)![2]).toBeCloseTo(3);
  });

  it('往墙那边跳，落在墙这边', () => {
    expect(reachable([0, 3, -0.3], [0, 0, 0.6], GIRTH, [WALL])[2]).toBeCloseTo(-0.1 - GIRTH);
  });
});

describe('台沿', () => {
  /** x 小于 0 是 1.1 米高的台子。 */
  const ground: Ground = {
    project: ([x, , z]) => ({ position: [x, x < 0 ? 1.1 : 0, z], normal: UP }),
  };
  const reach = { girth: GIRTH, ledge: 0.3 };
  const stride = (goal?: number): Parameters<typeof hopAhead>[0] => ({
    from: [-0.7, 1.1, 0],
    position: [-0.6, 1.1, 0],
    goal,
  });

  it('贴着台沿走，不伸出去', () => {
    const position = [-0.7, 1.1, 0.1];
    expect(keepLevel({ from: [-0.8, 1.1, 0], position }, reach, ground)).toBe(true);
    expect(position[0]).toBeLessThanOrEqual(-GIRTH * 1.5);
    expect(position[2]).toBeGreaterThan(0.05);
  });

  it('人在下面才跳下去，落在台沿外面', () => {
    expect(hopAhead(stride(), reach, ground)).toBeUndefined();
    expect(hopAhead(stride(1.1), reach, ground)).toBeUndefined();
    const { landing } = hopAhead(stride(0), reach, ground)!;
    expect(landing[0]).toBeGreaterThan(0.2);
    expect(landing[1]).toBe(0);
  });

  it('人站在台子边上，铆钉从下面扑上来落在台子上', () => {
    const stage = new Stage({ ground, hunter: [-0.15, 1.1, 0], still: true });
    const rivet = stage.spawn('false_rivet', { position: [1.8, 0, 0], slot: undefined });
    let struck = false;
    stage.run(12, (events) => (struck ||= events.some(({ type }) => type === 'strike')));
    expect(struck).toBe(true);
    expect(rivet.mover.position[1]).toBeGreaterThan(1);
  });

  it.each(['roof_lamp', 'pipe_worm', 'false_rivet'])('%s 在台子边上跟人打，不会踩下去', (name) => {
    const stage = new Stage({ ground, hunter: [-0.9, 1.1, 0], still: true });
    const creature = stage.spawn(name, { position: [-2.5, 1.1, 0], slot: undefined });
    let lowest = Infinity;
    stage.run(20, () => {
      if (creature.mover.mode === 'walk') lowest = Math.min(lowest, creature.mover.position[1]);
    });
    expect(lowest).toBeGreaterThan(1);
  });
});

describe('从藏处出来', () => {
  it('过路管窝在管子里，人不来不出声，走近了才钻出来动手', () => {
    const out = [0, 0, 3];
    const pose = { position: [0, 0.8, -3], up: UP, forward: [0, 0, 1], rail: out };
    const scene = haunt('pipe_exit', pose);
    const far = new Stage({ scene, hunter: [0, 0, 20], still: true });
    const asleep = far.spawn('pipe_worm');
    far.run(20);
    expect(asleep.stateName).toBe('nest');

    const near = new Stage({ scene, hunter: [0, 0, 2.2], still: true });
    const pipe = near.spawn('pipe_worm');
    const states = new Set<string>();
    let struck = false;
    near.run(20, (events) => {
      states.add(pipe.stateName);
      struck ||= events.some(({ type }) => type === 'strike');
    });
    expect([...states]).toEqual(expect.arrayContaining(['peek', 'come_out', 'hunt']));
    expect(struck).toBe(true);
  });

  it('挂檐灯吊得太高够不着人，会跳下来，落在墙这边，落得不比自由落体快多少', () => {
    const pose = { position: [0, 5, -0.3], up: UP, forward: [0, 0, -1] };
    const stage = new Stage({
      scene: haunt('lamp_hook', pose, [WALL]),
      hunter: [0.8, 0, -1.6],
      still: true,
    });
    const lamp = stage.spawn('roof_lamp');
    let fastest = 0;
    let airborne = 0;
    let previous = lamp.mover.position[1];
    let landed: Vec3 | undefined;
    stage.run(9, () => {
      const height = lamp.mover.position[1];
      if (lamp.stateName === 'pounce_down') {
        // 松手那一步原点从钩子换到灯身上，不算
        if (airborne > 0) fastest = Math.max(fastest, (previous - height) / FIXED_STEP);
        airborne += FIXED_STEP;
      }
      previous = height;
      if (lamp.stateName === 'recover') landed ??= [...lamp.mover.position];
    });
    expect(airborne).toBeGreaterThan(0.6);
    expect(fastest).toBeLessThan(13);
    expect(landed?.[1]).toBeCloseTo(0);
    expect(landed?.[2]).toBeLessThan(-0.5);
  });
});
