import { FIXED_STEP } from '#engine';
import type { HitOutcome, IncomingHit } from '../../src/plugins/creatures/combat/vitals.ts';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import type { CreatureEvent } from '../../src/plugins/creatures/creature/simulation.ts';
import type { Stage } from '../../tools/creatures/stage.ts';

/** 进过一次状态：进了哪个、从哪个来、是舞台上的第几秒。 */
export interface Entry {
  readonly to: string;
  readonly from: string;
  readonly at: number;
}

/** 跑一段时间，按顺序记下进过的状态。each 每一步都调，可以在里面动手或检查。 */
export function record(stage: Stage, seconds: number, each?: (events: CreatureEvent[]) => void): Entry[] {
  const entries: Entry[] = [];
  stage.run(seconds, (events) => {
    for (const event of events) {
      if (event.type === 'state') entries.push({ to: event.to, from: event.from, at: stage.time });
    }
    each?.(events);
  });
  return entries;
}

export const names = (entries: readonly Entry[]): string[] => entries.map(({ to }) => to);

/** 朝某个部位正中打一下。 */
export function shoot(creature: Creature, part: string, hit: Partial<IncomingHit> = {}): HitOutcome {
  const sphere = creature.vitals.spheres(creature.pose).find((candidate) => candidate.part === part);
  if (!sphere) throw new Error(`没有部位 ${part}`);
  return creature.receive({
    position: sphere.position,
    direction: [0, 0, -1],
    damage: 0,
    impact: 0,
    kind: 'bullet',
    ...hit,
  });
}

/** 一直跑到进了某个状态；到点还没进就报错，并写出走过的状态。 */
export function runUntil(stage: Stage, creature: Creature, state: string, limit: number): void {
  const passed: string[] = [creature.stateName];
  while (creature.stateName !== state) {
    if (limit <= 0) throw new Error(`没进到 ${state}，走过 ${passed.join('、')}`);
    passed.push(...names(record(stage, FIXED_STEP)));
    limit -= FIXED_STEP;
  }
}
