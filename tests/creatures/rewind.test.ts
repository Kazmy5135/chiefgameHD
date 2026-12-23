import { afterEach, expect, it, vi } from 'vitest';
import { SCENES } from '../../tools/creatures/scenes.ts';
import { Stage } from '../../tools/creatures/stage.ts';

afterEach(() => vi.restoreAllMocks());

it.each([
  ['kettle_crab', undefined],
  ['rain_catcher', undefined],
  ['pipe_worm', undefined],
  ['eaves_sovereign', undefined],
  ['roof_lamp', SCENES.beams],
] as const)('%s 哪一步算坏了就退回上一步，说一声，接着照常走', (name, scene) => {
  const complain = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const stage = new Stage({ hunter: [0, 0, 8], still: true, ...(scene && { scene }) });
  const creature = stage.spawn(name);
  stage.run(1);
  const stood = [...creature.mover.position];
  // 这一步里姿态一更新就是坏的
  const broken = vi.spyOn(creature.pose, 'isSound', 'get').mockReturnValue(false);
  creature.mover.velocity.fill(NaN);
  creature.pose.worldPosition[0].fill(Infinity);
  stage.run(0.1);
  expect(complain).toHaveBeenCalledOnce();
  expect(creature.mover.position).toEqual(stood);
  broken.mockRestore();
  stage.run(2);
  expect(creature.pose.isSound).toBe(true);
  expect(complain).toHaveBeenCalledOnce();
});
