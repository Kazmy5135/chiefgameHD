/**
 * 给猎手用的出口：骨架、通道、关键姿态、弹簧和叠加模块都和怪物共用一份。
 * 这里只转出，不写逻辑；猎手插件只许从这一个文件引。
 */
export { blockoutGenerator } from './bridge/blockoutLook.ts';
export { blockoutSchema } from './blockout/blockoutSchema.ts';
export { buildBlockout } from './blockout/buildBlockout.ts';
export { FLAT_GROUND, type Ground } from './creature/ground.ts';
export { Inertializer } from './dynamics/inertializer.ts';
export { SpringBank } from './dynamics/springBank.ts';
export { bendJoint, faceBone, hingeBone, pointBone } from './ik/twoBone.ts';
export { clamp, DEGREES, follow, lerp, moveTowards, saturate, smoothstep, wrapAngle } from './math/scalar.ts';
export {
  orientation,
  type Quat,
  quat,
  rotate,
  unrotate,
  type Vec3,
  vec3,
  yawDirection,
  yawOf,
  yawRotation,
} from './math/vector.ts';
export { Bumpers, bumpersSchema } from './modules/bumpers.ts';
export { Drag, dragSchema } from './modules/drag.ts';
export { Gaze } from './modules/gaze.ts';
export { LifeSigns, lifeSchema } from './modules/life.ts';
export { Recoil, recoilSchema } from './modules/recoil.ts';
export { SpringChain } from './modules/springChain.ts';
export { Strand } from './modules/strand.ts';
export { compileMotions, type Motion } from './motion/motion.ts';
export { motionsSchema } from './motion/motionSchema.ts';
export { fitSkeleton, mapModel, type ModelMap, modelMapSchema } from './rig/modelMap.ts';
export { Pose } from './rig/pose.ts';
export { Retarget } from './rig/retarget.ts';
export { Rig } from './rig/rig.ts';
export { rigSchema } from './rig/rigSchema.ts';
export { Skeleton } from './rig/skeleton.ts';
