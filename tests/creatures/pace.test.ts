import { FIXED_STEP } from '#engine';
import { describe, expect, it } from 'vitest';
import { shareAfter } from '../../src/plugins/creatures/bridge/bodySystem.ts';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { SCENES } from '../../tools/creatures/scenes.ts';
import { Stage } from '../../tools/creatures/stage.ts';

const after = (pace: number, waited: number, steps: number): number =>
  shareAfter({ pace, waited } as Creature, steps);

describe('怪隔几步走一次时画到几成', () => {
  it('两步走一次：前一步画前半段，后一步画后半段，中间接得上', () => {
    expect(after(2, 0, 0)).toBe(0);
    expect(after(2, 0, 1)).toBe(after(2, 1, 0));
    expect(after(2, 1, 1)).toBe(1);
  });

  it('下一次还没来就停在走完的样子，不往外推', () => {
    expect(after(2, 3, 0.5)).toBe(1);
  });

  it('走得太稀的不插值', () => {
    expect(after(8, 0, 0)).toBe(1);
  });
});

describe('闲着的怪几步并成一步走', () => {
  it.each(['kettle_crab', 'rain_catcher', 'false_eaves', 'stoker', 'roof_lamp'])(
    '%s 一步顶八步走上一分钟，不会越抖越大',
    (name) => {
      const scene = name === 'roof_lamp' ? SCENES.beams : SCENES.open;
      const stage = new Stage({ scene, weather: 0 });
      const creature = stage.spawn(name);
      stage.run(5);
      const root = creature.pose.worldPosition[0];
      const start = root[1];
      // 踩过台沿、被撞一下，都会离开原来的高度
      if (creature.mover.mode === 'walk') creature.mover.position[1] += 0.2;
      let highest = 0;
      for (let time = 0; time < 60; time += FIXED_STEP * 8) {
        stage.simulation.step(stage.world, FIXED_STEP * 8);
        highest = Math.max(highest, Math.abs(root[1] - start));
      }
      expect(highest).toBeLessThan(0.6);
    },
  );
});
