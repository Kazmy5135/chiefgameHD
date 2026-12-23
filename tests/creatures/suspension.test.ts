import { afterEach, expect, it, vi } from 'vitest';
import { FIXED_STEP } from '#engine';
import { SCENES } from '../../tools/creatures/scenes.ts';
import { Stage } from '../../tools/creatures/stage.ts';
import { shoot } from './scenario.ts';

afterEach(() => vi.restoreAllMocks());

it('死了还吊在梁上的灯，几步并成一步走，也不会越晃越大', () => {
  const complain = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const stage = new Stage({ scene: SCENES.beams, weather: 0 });
  const lamp = stage.spawn('roof_lamp');
  stage.run(5);
  shoot(lamp, 'sac', { damage: 9999, impact: 3 });
  stage.run(4);
  expect(lamp.stateName).toBe('dead');
  expect(lamp.mover.hung).toBe(true);
  const rest = [...lamp.pose.worldPosition[0]];
  for (let time = 0; time < 40; time += FIXED_STEP * 8) stage.simulation.step(stage.world, FIXED_STEP * 8);
  const drift = lamp.pose.worldPosition[0].map((value, axis) => Math.abs(value - rest[axis]));
  expect(Math.max(...drift)).toBeLessThan(0.3);
  expect(complain).not.toHaveBeenCalled();
});
