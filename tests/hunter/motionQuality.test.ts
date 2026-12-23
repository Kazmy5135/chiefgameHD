import { describe, expect, it } from 'vitest';
import { type ModelAsset, Random } from '#engine';
import {
  FLAT_GROUND,
  type Ground,
  type Pose,
  quat,
  rotate,
  type Vec3,
  vec3,
} from '../../src/plugins/creatures/kit.ts';
import { hunterBlockout, loadHunter } from '../../src/plugins/hunter/definition.ts';
import { readContent } from '../../tools/creatures/stage.ts';
import { scriptFor, SCRIPTS } from '../../tools/hunter/scripts.ts';
import { type Cue, Track } from '../../tools/hunter/track.ts';

const content = readContent();
const HUNTERS = ['barto'];

/** 踩住的脚最多差多少够不着，米。 */
const SLIDE_LIMIT = 0.01;
/** 骨头在世界里一步最多转多少度。蓄力砸最快那几步锤子约 40；翻面、绕远路都在 90 以上。 */
const JUMP_LIMIT = 60;
/** 身上哪里都不许插进地里这么深，米。 */
const SINK_LIMIT = 0.05;
/** 布片和铁链软，会甩，不算跳变。 */
const SOFT = /^(chain|vest|pouch)/;

interface Worst {
  slide: number;
  jump: number;
  jumped: string;
  sink: number;
  sunk: string;
}

/** 模型上每根骨头的角点，骨头自己的坐标。锤子砸进地里、铁链拖着地是应该的，不查。 */
function corners({ nodes }: ModelAsset): readonly (readonly Vec3[])[] {
  return nodes.map(({ name, primitives }) =>
    SOFT.test(name) || name === 'hammer' || name === 'hook'
      ? []
      : primitives.flatMap(({ positions }) =>
          Array.from({ length: positions.length / 3 }, (_, i) => [...positions.subarray(i * 3, i * 3 + 3)]),
        ),
  );
}

function lowest(pose: Pose, points: readonly Vec3[], bone: number, ground: Ground): number {
  return Math.min(
    ...points.map((point) => {
      const world = vec3.add(rotate(point, pose.worldRotation[bone]), pose.worldPosition[bone]);
      return world[1] - ground.project([world[0], pose.originPosition[1], world[2]]).position[1];
    }),
  );
}

function measure(track: Track, seconds: number, shape: readonly (readonly Vec3[])[], ground: Ground): Worst {
  const worst: Worst = { slide: 0, jump: 0, jumped: '', sink: 0, sunk: '' };
  const { body } = track;
  const { names } = body.pose.skeleton;
  track.run(0.05);
  let planted = body.legs.stride.feet.map(({ point, swing }) => ({ point: [...point], swing }));
  track.run(seconds, () => {
    worst.slide = Math.max(worst.slide, body.legs.error);
    planted.forEach(({ point, swing }, i) => {
      const now = body.legs.stride.feet[i];
      if (!swing && !now.swing) worst.slide = Math.max(worst.slide, vec3.distance(point, now.point));
    });
    planted = body.legs.stride.feet.map(({ point, swing }) => ({ point: [...point], swing }));
    names.forEach((name, bone) => {
      const at = `${name}@${track.time.toFixed(2)}`;
      const [now, before] = [body.pose.worldRotation[bone], body.previousPose.worldRotation[bone]];
      const jump = (2 * Math.acos(Math.min(1, Math.abs(quat.dot(now, before)))) * 180) / Math.PI;
      if (jump > worst.jump && !SOFT.test(name) && name !== 'hammer') [worst.jump, worst.jumped] = [jump, at];
      const sink = shape[bone].length > 0 ? -lowest(body.pose, shape[bone], bone, ground) : 0;
      if (sink > worst.sink) [worst.sink, worst.sunk] = [sink, at];
    });
    expect(body.pose.worldPosition.flat().every(Number.isFinite)).toBe(true);
  });
  return worst;
}

function expectSound(worst: Worst): void {
  expect.soft(worst.slide, '脚滑').toBeLessThan(SLIDE_LIMIT);
  expect.soft(worst.jump, worst.jumped).toBeLessThan(JUMP_LIMIT);
  expect.soft(worst.sink, worst.sunk).toBeLessThan(SINK_LIMIT);
}

const FLAT: Ground = { project: ([x, , z]) => ({ position: [x, 0, z], normal: [0, 1, 0] }) };
/** 往前每半米一级、高 0.16 米的台阶，走到 2 米高为止。 */
const STAIRS: Ground = {
  project: ([x, , z]) => {
    const step = Math.min(12, Math.max(0, Math.floor((z - 0.6) / 0.5)));
    return { position: [x, step * 0.16, z], normal: [0, 1, 0] };
  },
};

/** 栈道边沿：一步跨上 0.62 米，走两米再下来。 */
const LEDGE: Ground = {
  project: ([x, , z]) => ({ position: [x, z > 2 && z < 4 ? 0.62 : 0, z], normal: [0, 1, 0] }),
};

describe.each(HUNTERS)('%s', (name) => {
  const path = `hunters/${name}/body`;
  const model = hunterBlockout(content, path);
  const definition = loadHunter(content, path, model);
  const shape = corners(model);

  it.each([...new Set([...Object.keys(SCRIPTS), ...Object.keys(definition.actions)])])(
    '%s：脚不滑、不穿地、骨头不跳',
    (script) => {
      const { cues, from, seconds } = scriptFor(script, definition.actions);
      const track = new Track(definition, cues, FLAT);
      expectSound(measure(track, from + seconds + 0.6, shape, FLAT));
    },
  );

  it.each([1, 2.2, 3, 4.8])('每秒 %s 米往八个方向走都不滑', (speed) => {
    for (let turn = 0; turn < 8; turn++) {
      const angle = (turn * Math.PI) / 4;
      const walk = [Math.sin(angle) * speed, Math.cos(angle) * speed] as const;
      const { slide } = measure(new Track(definition, [{ at: 0.1, walk }], FLAT), 2.4, shape, FLAT);
      expect(slide, `往 ${turn * 45}° 走`).toBeLessThan(SLIDE_LIMIT);
    }
  });

  it('上台阶脚不滑、不插进台阶', () => {
    const track = new Track(definition, [{ at: 0.1, walk: [0, 2.2] }], STAIRS);
    const worst = measure(track, 3.5, shape, STAIRS);
    expect(worst.slide).toBeLessThan(SLIDE_LIMIT);
    expect(worst.jump, worst.jumped).toBeLessThan(JUMP_LIMIT);
    expect(track.body.pose.originPosition[1]).toBeGreaterThan(1);
  });

  it.each([2.2, 3, 4.8])('每秒 %s 米跨上、跨下栈道，腿不翻面，脚跟得上', (speed) => {
    const track = new Track(definition, [{ at: 0.1, walk: [0, speed] }], LEDGE);
    const { slide, jump, jumped } = measure(track, 6 / speed, shape, LEDGE);
    expect(jump, jumped).toBeLessThan(75);
    // 人一下就上去了，后脚跟过来之前难免差一点
    expect(slide).toBeLessThan(0.25);
  });

  it('乱跑、急停、猛掉头，铁链不像鞭子一样抽过头顶', () => {
    const random = new Random(3);
    const cues: Cue[] = [];
    let yaw = 0;
    for (let at = 0; at < 40; at += random.range(0.3, 1.4)) {
      yaw += random.next() < 0.45 ? 180 : random.range(-85, 85);
      cues.push({ at, yaw, walk: [0, random.next() < 0.25 ? 0 : 4.8] });
    }
    // 链子整条悬在台沿外，甩得最狠。
    const nothing: Ground = { project: ([x, , z]) => ({ position: [x, -100, z], normal: [0, 1, 0] }) };
    const track = new Track(definition, cues, { ...FLAT_GROUND, open: nothing });
    let highest = -Infinity;
    track.run(40, () => {
      const [hand, ...links] = track.body.trail.points;
      highest = Math.max(highest, ...links.map((link) => link[1] - hand[1]));
    });
    expect(highest).toBeLessThan(0.2);
  });

  it('挨着高台蹲下干活，脚不往台上踩，也不来回挪', () => {
    const beside: Ground = {
      project: ([x, , z]) => ({ position: [x, z > 0.12 ? 0.62 : 0, z], normal: [0, 1, 0] }),
    };
    const track = new Track(definition, [{ at: 0.1, state: { posture: 'carve' } }], beside);
    track.run(1.5);
    let steps = 0;
    track.run(3, () => {
      steps += track.footfalls.length;
      for (const { point } of track.body.legs.stride.feet) expect(point[1]).toBeLessThan(0.1);
    });
    expect(steps).toBe(0);
  });

  /** 出招以后某一刻，那根骨头相对人的位置和速度。 */
  function probe(action: string, at: number, bone: string, before: readonly Cue[] = []): [Vec3, number] {
    const track = new Track(definition, [...before, { at: 0.5, action }], FLAT);
    const index = definition.rig.skeleton.indexOf(bone);
    track.run(0.5 + at);
    const { pose, previousPose } = track.body;
    const offset = vec3.sub(pose.worldPosition[index], pose.originPosition);
    const speed = vec3.distance(pose.worldPosition[index], previousPose.worldPosition[index]) * 60;
    return [offset, speed];
  }

  it.each(['swing_1', 'swing_2', 'swing_3', 'smash'])('%s 的锤头在判定开着时从身前抡过', (action) => {
    const [from, to] = definition.actions[action].hit!;
    const before: Cue[] = action === 'smash' ? [{ at: 0, action: 'charge' }] : [];
    const samples = Array.from({ length: 7 }, (_, i) =>
      probe(action, from + ((to - from) * i) / 6, 'hammer_head', before),
    );
    const farthest = Math.max(...samples.map(([[, , z]]) => z));
    const fastest = Math.max(...samples.map(([, speed]) => speed));
    expect(farthest).toBeGreaterThan(1.1);
    expect(fastest).toBeGreaterThan(9);
  });

  it('过顶砸和蓄力砸，判定结束时锤头砸到地面', () => {
    for (const action of ['swing_3', 'smash']) {
      const [[, y]] = probe(action, definition.actions[action].hit![1] + 0.03, 'hammer_head');
      expect(y, action).toBeLessThan(0.35);
      expect(y, action).toBeGreaterThan(-0.05);
    }
  });

  it('钩子脱手时左手已经甩到身前', () => {
    const [[, y, z]] = probe('hook_throw', definition.actions.hook_throw.release!, 'arm_l_hand');
    expect(z).toBeGreaterThan(0.45);
    expect(y).toBeGreaterThan(1.2);
  });

  it('边走边甩钩：腿的步子和不甩钩时一样', () => {
    const walk: Cue = { at: 0.1, walk: [0, 3] };
    const plain = new Track(definition, [walk], FLAT);
    const throwing = new Track(definition, [walk, { at: 1, action: 'hook_throw' }], FLAT);
    for (const track of [plain, throwing]) track.run(1.5);
    const feet = (track: Track): Vec3[] => track.body.legs.stride.feet.map(({ point }) => point);
    feet(plain).forEach((point, i) => expect(vec3.distance(point, feet(throwing)[i])).toBeLessThan(1e-6));
  });

  it('同样的输入，姿态逐位相同', () => {
    const { cues } = SCRIPTS.combo;
    const runs = [0, 1].map(() => {
      const track = new Track(definition, cues, FLAT);
      track.run(1.5);
      return track.body.pose.worldPosition;
    });
    expect(runs[0]).toEqual(runs[1]);
  });
});
