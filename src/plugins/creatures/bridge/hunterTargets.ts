import { type Entity, Interpolated, Transform, type World } from '#engine';
import type { CreatureEvent, CreatureSimulation } from '../creature/simulation.ts';
import type { Surroundings, Target } from '../creature/surroundings.ts';
import { HunterDummy, hunterDummySchema } from '../target/hunterDummy.ts';
import { Hunter, type HunterTrack, Track } from './components.ts';

/** 怪物那边拿什么名字叫这个人；事件里的 target 就是它。 */
export const targetId = (entity: Entity): string => `hunter_${entity}`;

/** 把带 Hunter 的实体变成怪物眼里的目标；没人控制的靶子由这里带着走。 */
export class HunterTargets {
  update(world: World, surroundings: Surroundings, simulation: CreatureSimulation, dt: number): Target[] {
    return [...world.query(Hunter, Transform)].flatMap(([entity, hunter, { position }]): Target[] => {
      const { radius, height, control, health, isEvading } = hunter;
      const track = world.get(entity, Track) ?? this.enter(world, entity);
      const { dummy, previous, velocity } = track;
      if (dummy) {
        const held = [...simulation.creatures.values()].find(({ held }) => held?.target === dummy.id)?.held;
        const input = control === 'still' ? { x: 0, z: 0, run: false } : undefined;
        dummy.update(surroundings, input, held?.position, dt);
        position.set(dummy.position);
        return [dummy];
      }
      for (let axis = 0; axis < 3; axis++) velocity[axis] = (position[axis] - previous[axis]) / dt;
      previous.set(position);
      if (health <= 0) return [];
      const id = targetId(entity);
      return [{ id, position: [...position], velocity, radius, height, healthFraction: health, isEvading }];
    });
  }

  receive(world: World, events: readonly CreatureEvent[]): void {
    for (const event of events) {
      if (event.type !== 'strike') continue;
      for (const [, { dummy }] of world.query(Track)) if (dummy?.id === event.target) dummy.receive(event);
    }
  }

  private enter(world: World, entity: Entity): HunterTrack {
    const { radius, height, control } = world.require(entity, Hunter);
    const { position, rotation } = world.require(entity, Transform);
    const config = hunterDummySchema.parse({ radius, height });
    const dummy = control === 'player' ? undefined : new HunterDummy(targetId(entity), config, [...position]);
    if (dummy) world.set(entity, Interpolated, { position: position.slice(), rotation: rotation.slice() });
    return world.set(entity, Track, { previous: position.slice(), velocity: [0, 0, 0], dummy });
  }
}
