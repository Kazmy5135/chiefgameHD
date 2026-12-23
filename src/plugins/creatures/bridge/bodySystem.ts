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
import type { Pose } from '../rig/pose.ts';
import { Body, type CreatureBody } from './components.ts';

/** 弱到看不见的就关掉。 */
const FAINTEST = 0.01;

/** 画面：把模拟出来的姿态插到这一帧，搬到模型骨骼上，再开关身上的特效。 */
export const bodySystem: System = {
  name: 'creatures.body',
  phase: 'procedural',
  update({ world, alpha }: SystemContext): void {
    for (const [, body] of world.query(Body)) {
      body.rendered.interpolate(body.creature.previousPose, body.creature.pose, alpha);
      driveEmitters(world, body);
    }
    for (const [entity, { asset, pose }] of world.query(ModelInstance)) {
      const body = world.get(entity, Body) ?? world.get(world.get(entity, Parent) ?? entity, Body);
      body?.retargets.get(asset)?.write(body.rendered, pose);
    }
  },
};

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
