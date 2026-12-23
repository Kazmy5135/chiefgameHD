import {
  type ContentLibrary,
  Emitter,
  type Entity,
  type ModelAsset,
  ModelInstance,
  Parent,
  type System,
  type SystemContext,
  Transform,
  type World,
} from '#engine';
import type { Creature as SimulatedCreature } from '../creature/creature.ts';
import { perpendicular } from '../modules/curve.ts';
import { orientation, quat, rotate, unrotate, vec3 } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import { Retarget, retargetSchema, type RetargetTable } from '../rig/retarget.ts';
import { Body, type CreatureBody } from './components.ts';

/** 弱到看不见的就关掉。 */
const FAINTEST = 0.01;

/** 画面：把模拟出来的姿态插到这一帧，搬到模型骨骼上，再开关身上的特效。 */
export class BodySystem implements System {
  readonly name = 'creatures.body';
  readonly phase = 'procedural';
  private readonly content: ContentLibrary;

  constructor(content: ContentLibrary) {
    this.content = content;
  }

  update({ world, alpha }: SystemContext): void {
    for (const [entity, body] of world.query(Body)) {
      const { creature, rendered } = body;
      rendered.interpolate(creature.previousPose, creature.pose, alpha);
      for (const { asset, pose } of modelsOf(world, entity)) this.retarget(body, asset).write(rendered, pose);
      driveEmitters(world, body);
    }
  }

  private retarget({ creature, retargets }: CreatureBody, model: ModelAsset): Retarget {
    const known = retargets.get(model);
    if (known) return known;
    const retarget = new Retarget(model, creature.definition.rig, this.tableFor(creature, model.name));
    retargets.set(model, retarget);
    return retarget;
  }

  /** 方块骨架和怪物同名，不需要对照表。 */
  private tableFor({ definition }: SimulatedCreature, gltf: string): RetargetTable | undefined {
    const tables = this.content.list(`${definition.path}/models/`);
    return tables.map((path) => this.content.load(path, retargetSchema)).find((table) => table.gltf === gltf);
  }
}

/** 怪物身上的模型：自己的，或换模型套装时挂在下面的那几件。 */
function* modelsOf(world: World, entity: Entity): Generator<{ asset: ModelAsset; pose: Writable }> {
  const own = world.get(entity, ModelInstance);
  if (own) yield own;
  for (const [, parent, model] of world.query(Parent, ModelInstance)) if (parent === entity) yield model;
}

type Writable = Parameters<Retarget['write']>[1];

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
