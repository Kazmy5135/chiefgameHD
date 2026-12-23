import { DEGREES, quat, type Quat, rotate, type Vec3, vec3, yawRotation } from '../../creatures/kit.ts';

/** 一只靴子的尺寸，都相对脚掌弯折处正下方的地面，脚平放、脚尖朝 +Z。 */
export interface FootShape {
  /** 脚踝。 */
  readonly ankle: Readonly<Vec3>;
  /** 脚掌弯折处（toe 骨头）。 */
  readonly toe: Readonly<Vec3>;
  /** 脚尖比脚掌弯折处靠前多远，米。 */
  readonly tip: number;
  /** 脚跟着地点在后面多远，米。 */
  readonly heel: number;
}

/** 脚摆成什么样：脚踝在哪、靴子和脚尖各朝哪。 */
export interface FootPose {
  readonly ankle: Vec3;
  readonly boot: Quat;
  readonly toe: Quat;
}

/**
 * 脚掌落在 point、朝向 yaw 时靴子的姿态。
 * pitch 大于 0 是抬脚跟：绕脚掌转，脚尖留在地上；小于 0 是翘脚尖：绕脚跟转。
 * 支点始终不动，所以滚着走脚也不滑。airborne 是离地几成：离了地脚尖慢慢跟靴子拉直，也不往地里戳。
 */
export function placeFoot(
  shape: FootShape,
  point: Readonly<Vec3>,
  { yaw, pitch, airborne }: { yaw: number; pitch: number; airborne: number },
): FootPose {
  const flat = yawRotation(yaw);
  const boot = quat.mul(flat, quat.fromAxisAngle([1, 0, 0], pitch * DEGREES));
  // 抬脚跟时支点是脚掌弯折处，它离地有一点高度，靴子绕它转。
  const pivot: Vec3 = pitch > 0 ? [...shape.toe] : [0, 0, -shape.heel];
  const tip = pitch > 0 ? Math.sin(pitch * DEGREES) * shape.tip * airborne : 0;
  const at = (local: Readonly<Vec3>): Vec3 => {
    const turned = vec3.add(rotate(vec3.sub(local as Vec3, pivot), boot), rotate(pivot, flat));
    turned[1] += tip;
    return vec3.add(turned, point as Vec3);
  };
  const toe = pitch > 0 ? quat.slerp(flat, boot, airborne) : boot;
  return { ankle: at(shape.ankle), boot, toe };
}
