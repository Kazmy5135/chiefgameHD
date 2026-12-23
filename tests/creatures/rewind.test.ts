import { afterEach, expect, it, vi } from 'vitest';
import type { Pose } from '../../src/plugins/creatures/rig/pose.ts';
import { SCENES } from '../../tools/creatures/scenes.ts';
import { Stage } from '../../tools/creatures/stage.ts';

afterEach(() => vi.restoreAllMocks());

it('骨头飞到场地外很远也算坏，不等它变成无穷大', () => {
  const { pose } = new Stage({}).spawn('kettle_crab');
  expect(pose.isSound).toBe(true);
  pose.worldPosition[0][1] = 1e6;
  expect(pose.isSound).toBe(false);
});

it.each([
  ['kettle_crab', undefined],
  ['rain_catcher', undefined],
  ['pipe_worm', undefined],
  ['eaves_sovereign', undefined],
  ['roof_lamp', SCENES.beams],
] as const)('%s 接连几步都算坏，就停在坏之前的样子，说一声；好了接着照常走', (name, scene) => {
  const complain = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const stage = new Stage({ hunter: [0, 0, 8], still: true, ...(scene && { scene }) });
  const creature = stage.spawn(name);
  stage.run(1);
  const stood = [...creature.mover.position];
  const place = creature.appendages.placeBody.bind(creature.appendages);
  const broken = vi.spyOn(creature.appendages, 'placeBody').mockImplementation((pose: Pose, ...rest) => {
    place(pose, ...rest);
    pose.originRotation.fill(NaN);
  });
  stage.run(0.2);
  expect(complain).toHaveBeenCalled();
  expect(creature.pose.isSound).toBe(true);
  expect(creature.mover.position).toEqual(stood);
  broken.mockRestore();
  complain.mockClear();
  stage.run(2);
  expect(creature.pose.isSound).toBe(true);
  expect(complain).not.toHaveBeenCalled();
});
