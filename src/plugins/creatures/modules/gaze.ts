import type { Random } from '#engine';
import { clamp, DEGREES, moveTowards, wrapAngle } from '../math/scalar.ts';
import { orientation, type Quat, unrotate, UP, type Vec3, vec3 } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import type { Rig } from '../rig/rig.ts';

interface Aim {
  readonly bone: number;
  readonly parent: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly weight: number;
  /** 静止时的朝向，抵掉它之后目标就在 +Z 附近。 */
  readonly facing: Quat;
  readonly deadZone: number;
  readonly glance: readonly [number, number];
  /** 当前盯着的角度，度。 */
  current: [number, number];
  /** 眼睛转到了哪，度。追着 current，但一步转不了太多。 */
  readonly shown: [number, number];
  wait: number;
}

/** 就算没超出死区，隔这么久也会重新对一下，秒。 */
const REFIXATE = [0.7, 2.6] as const;
/** 瞟一眼停多久，秒。 */
const GLANCE = [1.2, 4] as const;
/** 重新对准时的误差，占死区的比例：眼睛不会每次都落在正中。 */
const SLOPPINESS = 0.35;
/** 眼睛最快转多快，度/秒：猛地看过去也要三四步，目标绕到背后时不会一帧翻过去。 */
const SACCADE = 900;

/**
 * 看向目标：眼睛、炮口、钳子都走这里。
 * 只往自由度上加角度，之后照样过弹簧和范围限制，所以转不过去时会停在极限上。
 */
export class Gaze {
  private readonly aims: readonly Aim[];
  private readonly rig: Rig;
  private readonly random: Random;

  constructor(rig: Rig, random: Random) {
    this.rig = rig;
    this.random = random;
    this.aims = [...rig.aims.values()].map(({ bone, yaw, pitch, weight, facing, deadZone, glance }) => {
      const index = rig.skeleton.indexOf(bone);
      return {
        bone: index,
        parent: rig.skeleton.parents[index],
        yaw: rig.channels.indexOf(yaw),
        pitch: rig.channels.indexOf(pitch),
        weight: rig.channels.indexOf(weight),
        facing: looking(facing),
        deadZone,
        glance,
        current: [0, 0],
        shown: [0, 0],
        wait: random.range(...REFIXATE),
      };
    });
  }

  add(target: Float64Array, pose: Pose, focus: Readonly<Vec3> | undefined, dt: number): void {
    for (const aim of this.aims) {
      this.update(aim, pose, focus, dt);
      const { shown, current } = aim;
      for (const axis of [0, 1] as const) shown[axis] = moveTowards(shown[axis], current[axis], SACCADE * dt);
      this.turn(target, aim.yaw, shown[0] * target[aim.weight]);
      this.turn(target, aim.pitch, shown[1] * target[aim.weight]);
    }
  }

  /** 目标绕到背后时角度会从一头跳到另一头，不截住的话弹簧会一帧甩过去。 */
  private turn(target: Float64Array, channel: number, angle: number): void {
    target[channel] = clamp(target[channel] + angle, this.rig.min[channel], this.rig.max[channel]);
  }

  private update(aim: Aim, pose: Pose, focus: Readonly<Vec3> | undefined, dt: number): void {
    aim.wait -= dt;
    if (!focus) {
      this.glance(aim);
      return;
    }
    const [yaw, pitch] = direction(aim, pose, focus);
    const error = Math.hypot(wrapAngle((yaw - aim.current[0]) * DEGREES) / DEGREES, pitch - aim.current[1]);
    if (error <= aim.deadZone && aim.wait > 0) return;
    const slop = aim.deadZone * SLOPPINESS;
    aim.current = [yaw + this.random.range(-slop, slop), pitch + this.random.range(-slop, slop)];
    aim.wait = this.random.range(...REFIXATE);
  }

  /** 没人可盯：两只眼各看各的。 */
  private glance(aim: Aim): void {
    if (aim.wait > 0) return;
    const [yaw, pitch] = aim.glance;
    aim.current = [this.random.range(-yaw, yaw), this.random.range(-pitch, pitch)];
    aim.wait = this.random.range(...GLANCE);
  }
}

/** 正对 direction、头顶尽量朝上的朝向。 */
function looking(direction: Vec3): Quat {
  const forward = vec3.normalize(direction);
  return orientation(vec3.addScaled(UP as Vec3, forward, -forward[1]), forward);
}

/** 目标相对静止朝向的偏航和俯仰，度。俯仰正值向下，与绕 +X 转一致。 */
function direction(aim: Aim, pose: Pose, focus: Readonly<Vec3>): [number, number] {
  const offset = vec3.sub(focus as Vec3, pose.worldPosition[aim.bone]);
  const [x, y, z] = unrotate(unrotate(offset, pose.worldRotation[aim.parent]), aim.facing);
  return [Math.atan2(x, z) / DEGREES, -Math.atan2(y, Math.hypot(x, z)) / DEGREES];
}
