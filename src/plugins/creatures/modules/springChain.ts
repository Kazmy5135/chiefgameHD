import { clamp } from '../math/scalar.ts';
import { rotate, type Vec3, vec3 } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import type { ChainConfig } from '../rig/rigSchema.ts';
import type { Skeleton } from '../rig/skeleton.ts';
import { bridge } from './curve.ts';
import { Strand, type StrandStep } from './strand.ts';

export interface ChainPull {
  readonly target: Readonly<Vec3>;
  /** 0 不管目标，1 尽力够到。 */
  readonly weight: number;
}

/** 够目标时来回算几遍。 */
const REACH_ROUNDS = 6;

/**
 * 被动的弹簧链：尾巴、挂件、软管。形状由骨骼动作给，这里只加惯性和重力；
 * 末端可以去够一个目标。要自己发力、缠东西的用 Tentacle。
 */
export class SpringChain {
  private readonly bones: readonly number[];
  private readonly rootLink: Vec3;
  private readonly strand: Strand;
  private readonly step: StrandStep;

  constructor(skeleton: Skeleton, config: ChainConfig) {
    const bones = config.bones.map((name) => skeleton.indexOf(name));
    const tip = skeleton.indexOf(config.tip);
    this.bones = [...bones, tip];
    this.rootLink = vec3.normalize(skeleton.offset[this.bones[1]] as Vec3);
    this.strand = new Strand(skeleton, bones, tip, {
      stiffness: [config.stiffness, config.stiffness],
      damping: 0,
      drag: config.damping,
      maxBend: [config.maxBend, config.maxBend],
      radius: [0, 0],
      belly: [0, -1, 0],
    });
    this.step = { limp: 0, gravity: config.gravity, stretch: 1 };
  }

  /** 放到动作给的形状上，不留速度。 */
  reset(pose: Pose): void {
    this.strand.reset(this.readShape(pose));
  }

  /** pose 里先是动作给的形状，出来是带惯性的形状。 */
  update(pose: Pose, pull: ChainPull | undefined, dt: number): void {
    const shape = this.readShape(pose);
    const parent = pose.skeleton.parents[this.bones[0]];
    const rotation = parent < 0 ? pose.originRotation : pose.worldRotation[parent];
    const effort = clamp(pull?.weight ?? 0, 0, 1);
    if (pull && effort > 0) this.reach(shape, pull.target, effort);
    // 使劲去够的时候，力气抵掉了重力。
    const step = { ...this.step, gravity: this.step.gravity * (1 - effort) };
    this.strand.update(shape, rotate(this.rootLink, rotation), step, dt);
    this.strand.write(pose, step);
  }

  private readShape(pose: Pose): Vec3[] {
    for (const bone of this.bones) pose.updateBone(bone);
    return this.bones.map((bone) => [...pose.worldPosition[bone]]);
  }

  private reach(shape: Vec3[], target: Readonly<Vec3>, effort: number): void {
    const last = shape.length - 1;
    vec3.lerp(shape[last], target as Vec3, effort, shape[last]);
    bridge(shape, this.strand.lengths, last, { rounds: REACH_ROUNDS });
  }
}
