import type { System } from '../ecs/systems.ts';
import { defineRuntimeComponent, type Entity, type World } from '../ecs/world.ts';
import { Animator, ModelInstance, type ModelInstanceData } from '../scene/components.ts';
import { nextMotion } from '../scene/motion.ts';
import {
  blendFrom,
  computeGlobals,
  computePalette,
  copyPose,
  createRestPose,
  sampleClip,
  type Pose,
} from './pose.ts';

/** 动作切换时的过渡状态。 */
const Transition = defineRuntimeComponent<{ clip: string; readonly from: Pose; elapsed: number }>(
  'Animator.Transition',
);

/** 每帧把姿势恢复成静止的，有 Animator 的再叠上动画。 */
export const animationSystem: System = {
  name: 'animation.sample',
  phase: 'animation',
  update: ({ world, dt }) => {
    for (const [entity, model] of world.query(ModelInstance)) {
      if (world.get(entity, Animator)) animate(world, entity, model, dt);
      else copyPose(model.restPose, model.pose);
    }
  },
};

function animate(world: World, entity: Entity, model: ModelInstanceData, dt: number): void {
  const { asset, pose } = model;
  const animator = world.require(entity, Animator);
  const clip = asset.clips.get(animator.clip);
  if (!clip) throw new Error(`模型 ${asset.name} 没有动画 ${animator.clip}`);
  const transition =
    world.get(entity, Transition) ??
    world.set(entity, Transition, { clip: clip.name, from: createRestPose(asset), elapsed: Infinity });
  if (transition.clip !== clip.name) {
    transition.clip = clip.name;
    transition.elapsed = 0;
    copyPose(pose, transition.from);
    animator.time = 0;
  }
  animator.time += dt * animator.speed;
  transition.elapsed += dt;

  copyPose(model.restPose, pose);
  const { duration } = clip;
  const wrapped = duration > 0 ? ((animator.time % duration) + duration) % duration : 0;
  sampleClip(clip, animator.loop ? wrapped : Math.min(animator.time, duration), pose);
  if (transition.elapsed < animator.fade)
    blendFrom(transition.from, pose, transition.elapsed / animator.fade);
}

/** 姿态定稿后算矩阵。排在 procedural 之后，IK 的修改才算数。 */
export const skeletonSystem: System = {
  name: 'animation.skeleton',
  phase: 'late',
  update: ({ world }) => {
    for (const [, model] of world.query(ModelInstance)) {
      const { asset, pose, globals, previousGlobals, primitives } = model;
      previousGlobals.set(globals);
      computeGlobals(asset, pose, globals);
      model.motion = nextMotion(model.motion, previousGlobals, globals);
      for (const { skinned } of primitives) {
        if (skinned) computePalette(asset.skins[skinned.skin], globals, skinned.palette);
      }
    }
  },
};
