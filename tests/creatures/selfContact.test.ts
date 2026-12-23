import { describe, expect, it } from 'vitest';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { rotate, unrotate, type Vec3, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import type { SpawnOptions } from '../../src/plugins/creatures/creature/simulation.ts';
import { Stage, type StageOptions } from '../../tools/creatures/stage.ts';

/** 天气一轮里雨停着的一秒。 */
const DRY = 10;

function show(
  name: string,
  motion: string,
  options: Partial<SpawnOptions> = {},
  stageOptions: StageOptions = {},
): { stage: Stage; creature: Creature } {
  const stage = new Stage({ weather: DRY, ...stageOptions });
  return { stage, creature: stage.spawn(name, { showcase: { show: motion, rest: 1 }, ...options }) };
}

const at = (creature: Creature, bone: string): Vec3 =>
  creature.pose.worldPosition[creature.pose.skeleton.indexOf(bone)];

const channel = (creature: Creature, name: string): number =>
  creature.values[creature.definition.rig.channels.indexOf(name)];

/** 一段骨头上均匀取的几个点。 */
function along(creature: Creature, from: string, to: string): Vec3[] {
  return Array.from({ length: 9 }, (_, i) => vec3.lerp(at(creature, from), at(creature, to), i / 8));
}

function gap(a: readonly Vec3[], b: readonly Vec3[]): number {
  return Math.min(...a.flatMap((p) => b.map((q) => vec3.distance(p, q))));
}

describe('老汽包的手', () => {
  /** 前臂和大腿半径加起来，米。 */
  const THICKNESS = 0.75;

  it.each([
    ['drum_pry_l', 'l', 'grasp', 'valve_l1'],
    ['drum_pry_r', 'r', 'grasp', 'valve_r1'],
    ['drum_reseal', 'l', 'seam', 'stage'],
    ['drum_reseal', 'r', 'seam', 'stage'],
  ])('%s：%s 侧手心贴住抓点，手臂绕开大腿、不进地', (motion, side, weight, meter) => {
    const { stage, creature } = show('old_boiler', motion, { meters: { [meter]: 1 } });
    let held = 0;
    stage.run(5, () => {
      if (channel(creature, `arm_${side}.${weight}`) < 0.99) return;
      held++;
      expect(creature.appendages.graspError).toBeLessThan(0.02);
      const arm = [
        ...along(creature, `arm_${side}_upper`, `arm_${side}_fore`),
        ...along(creature, `arm_${side}_fore`, `arm_${side}_hand`),
      ];
      const leg = [
        ...along(creature, `leg_${side}1_thigh`, `leg_${side}1_shin`),
        ...along(creature, `leg_${side}1_shin`, `leg_${side}1_boot`),
      ];
      expect(gap(arm, leg)).toBeGreaterThan(THICKNESS);
      expect(Math.min(...arm.map(([, y]) => y))).toBeGreaterThan(0.2);
    });
    expect(held).toBeGreaterThan(60);
  });
});

describe('借檐的腿', () => {
  /** 棚顶往前沿斜下去的坡度，铁皮底面离身体中心线的高度。 */
  const SLOPE = Math.tan((13 * Math.PI) / 180);
  const LEG_RADIUS = 0.12;

  it.each(['roof_bite', 'roof_kneeled_l', 'roof_kneeled_r', 'roof_death', 'roof_haul'])(
    '%s 压得再低，胯和大腿也在铁皮底下',
    (motion) => {
      const { stage, creature } = show('false_eaves', motion);
      const body = creature.pose.skeleton.indexOf('body');
      stage.run(5, () => {
        const center = creature.pose.worldPosition[body];
        const turn = creature.pose.worldRotation[body];
        for (const leg of ['leg_l1', 'leg_r1', 'leg_l2', 'leg_r2']) {
          const bones = [
            ...along(creature, `${leg}_hip`, `${leg}_thigh`),
            ...along(creature, `${leg}_thigh`, `${leg}_shin`),
          ];
          for (const point of bones) {
            const [x, y, z] = unrotate(vec3.sub(point, center), turn);
            const under = Math.abs(x) < 1.6 && Math.abs(z) < 1.3;
            if (under) expect(y + z * SLOPE).toBeLessThan(-LEG_RADIUS / 2);
          }
        }
      });
    },
  );
});

describe('接雨的眼睛', () => {
  /** 斜到头还差一点算盯着，度。 */
  const TOLERANCE = 28;

  it('六只都转向人，人走到哪跟到哪', () => {
    const { stage, creature } = show('rain_catcher', 'funnel_ready', {}, { hunter: [-3, 0, 4], still: true });
    const { rig } = creature.definition;
    const errors = (): number[] =>
      [...rig.aims].flatMap(([name, { bone, facing }]) => {
        if (!name.startsWith('eye_')) return [];
        const index = creature.pose.skeleton.indexOf(bone);
        const looking = vec3.normalize(rotate(facing, creature.pose.worldRotation[index]));
        const head = vec3.add(stage.hunter!.position, [0, stage.hunter!.height * 0.85, 0]);
        const wanted = vec3.normalize(vec3.sub(head, creature.pose.worldPosition[index]));
        return [(vec3.angle(looking, wanted) * 180) / Math.PI];
      });
    stage.run(3);
    expect(errors()).toHaveLength(6);
    expect(Math.max(...errors())).toBeLessThan(TOLERANCE);
    vec3.set(3, 0, 4, stage.hunter!.position);
    stage.run(4);
    expect(Math.max(...errors())).toBeLessThan(TOLERANCE);
  });
});
