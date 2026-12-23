import {
  Emitter,
  type Entity,
  ModelInstance,
  Parent,
  type System,
  type SystemContext,
  Transform,
  type World,
} from '#engine';
import { perpendicular } from '../modules/curve.ts';
import { orientation, quat, rotate, unrotate, vec3 } from '../math/vector.ts';
import type { Creature as SimulatedCreature } from '../creature/creature.ts';
import type { Pose } from '../rig/pose.ts';
import { Body, type CreatureBody } from './components.ts';

/** 弱到看不见的就关掉。 */
const FAINTEST = 0.01;
/** 隔得比这还稀的怪又远又闲，不值得每帧插值。 */
const SMOOTH_PACE = 4;

/** 画面：把模拟出来的姿态插到这一帧，搬到模型骨骼上，再开关身上的特效。 */
export const bodySystem: System = {
  name: 'creatures.body',
  phase: 'procedural',
  update({ world, alpha }: SystemContext): void {
    const moved = new Set<CreatureBody>();
    for (const [, body] of world.query(Body)) {
      if (!refresh(body, alpha)) continue;
      moved.add(body);
      driveEmitters(world, body);
    }
    for (const [entity, { asset, pose }] of world.query(ModelInstance)) {
      const body = world.get(entity, Body) ?? world.get(world.get(entity, Parent) ?? entity, Body);
      if (body && moved.has(body)) body.retargets.get(asset)?.write(body.rendered, pose);
    }
  },
};

/** 从上一次走到这一次，再过 steps 个固定步该画到几成。走得太稀的不插，直接画成走完的样子。 */
export function shareAfter({ pace, waited }: SimulatedCreature, steps: number): number {
  return pace > SMOOTH_PACE ? 1 : Math.min(1, (waited + steps) / pace);
}

/** 算出这一帧画的姿态，返回和上一帧比变没变。 */
function refresh(body: CreatureBody, alpha: number): boolean {
  const { creature, rendered } = body;
  const share = shareAfter(creature, alpha);
  if (share < 1) {
    rendered.interpolate(creature.previousPose, creature.pose, share);
    body.drawnStep = -1;
    return true;
  }
  if (body.drawnStep === creature.steps) return false;
  rendered.copyFrom(creature.pose);
  body.drawnStep = creature.steps;
  return true;
}

function driveEmitters(world: World, { creature, rendered, emitters }: CreatureBody): void {
  for (const [name, entity] of emitters) {
    const strength = creature.emitters.get(name) ?? 0;
    const emitter = world.require(entity, Emitter);
    emitter.active = strength > FAINTEST;
    emitter.rate = strength;
    const { bone, offset, direction } = creature.definition.config.emitters[name];
    aimEmitter(world, entity, rendered, { bone: rendered.skeleton.indexOf(bone), offset, direction });
  }
}

interface Nozzle {
  readonly bone: number;
  readonly offset: number[];
  readonly direction: number[];
}

/** 喷口按怪物自己的骨架摆，换了模型也不用另外对。特效沿实体的 +Y 喷。 */
function aimEmitter(world: World, entity: Entity, pose: Pose, { bone, offset, direction }: Nozzle): void {
  const { position, rotation } = world.require(entity, Transform);
  const facing = pose.worldRotation[bone];
  const at = vec3.add(pose.worldPosition[bone], rotate(offset, facing));
  position.set(unrotate(vec3.sub(at, pose.originPosition), pose.originRotation));
  const local = quat.mul(quat.conjugate(pose.originRotation), facing);
  rotation.set(quat.mul(local, orientation(direction, perpendicular([0, 0, 1], direction))));
}
