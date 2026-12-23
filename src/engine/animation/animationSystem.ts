import type { System } from '../ecs/systems.ts';
import { defineRuntimeComponent } from '../ecs/world.ts';
import { Animator, ModelInstance } from '../scene/components.ts';
import {
  blendFrom,
  computeGlobals,
  computePalette,
  copyPose,
  restPose,
  sampleClip,
  type Pose,
} from './pose.ts';

/** 动作切换时的过渡状态。 */
const Transition = defineRuntimeComponent<{ clip: string; from: Pose; elapsed: number }>(
  'Animator.Transition',
);

/** 推进动画，把结果写进 ModelInstance.pose。 */
export const animationSystem: System = {
  name: 'animation.sample',
  phase: 'animation',
  update: ({ world, dt }) => {
    for (const [entity, animator, { asset, pose }] of world.query(Animator, ModelInstance)) {
      const clip = asset.clips.get(animator.clip);
      if (!clip) throw new Error(`模型 ${asset.name} 没有动画 ${animator.clip}`);
      let transition = world.get(entity, Transition);
      if (!transition) {
        const settled = { clip: clip.name, from: restPose(asset), elapsed: Infinity };
        transition = world.set(entity, Transition, settled);
      } else if (transition.clip !== clip.name) {
        transition.clip = clip.name;
        transition.elapsed = 0;
        copyPose(pose, transition.from);
        animator.time = 0;
      }
      animator.time += dt * animator.speed;
      transition.elapsed += dt;
      const { duration } = clip;
      const wrapped = duration > 0 ? ((animator.time % duration) + duration) % duration : 0;
      sampleClip(clip, animator.loop ? wrapped : Math.min(animator.time, duration), pose);
      if (transition.elapsed < animator.fade)
        blendFrom(transition.from, pose, transition.elapsed / animator.fade);
    }
  },
};

/** 姿态定稿后算矩阵。排在 procedural 之后，IK 的修改才算数。 */
export const skeletonSystem: System = {
  name: 'animation.skeleton',
  phase: 'late',
  update: ({ world }) => {
    for (const [, { asset, pose, globals, previousGlobals, primitives }] of world.query(ModelInstance)) {
      previousGlobals.set(globals);
      computeGlobals(asset, pose, globals);
      for (const { skinned } of primitives) {
        if (skinned) computePalette(asset.skins[skinned.skin], globals, skinned.palette);
      }
    }
  },
};
