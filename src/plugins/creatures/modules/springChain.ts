import { clamp, DEGREES } from '../math/scalar.ts';
import { quat, type Quat, rotate, unrotate, type Vec3, vec3 } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import type { ChainConfig } from '../rig/rigSchema.ts';
import type { Skeleton } from '../rig/skeleton.ts';

export interface ChainPull {
  readonly target: Readonly<Vec3>;
  /** 0 不管目标，1 尽力够到。 */
  readonly weight: number;
}

/** 长度修正反作用到上一节的比例；1 最准但会抖。 */
const REACTION = 0.9;

/**
 * 弹簧链：颈链、管身、触腕。根部跟着身体走，后面每一节带着惯性甩，
 * 同时被拉回动作给的形状；末端可以去够一个目标，这时它就是多节 IK。
 *
 * 每步先让各节点按惯性走，再从末端往根部拉（够目标），最后从根部往末端定死长度和弯曲上限。
 */
export class SpringChain {
  private readonly config: ChainConfig;
  private readonly bones: readonly number[];
  private readonly tipBone: number;
  /** 各节在自己骨头坐标里指向下一节的向量。 */
  private readonly links: readonly Vec3[];
  private readonly lengths: readonly number[];
  private readonly points: Vec3[];
  private readonly previous: Vec3[];
  private readonly shape: Vec3[];

  constructor(skeleton: Skeleton, config: ChainConfig) {
    this.config = config;
    this.bones = config.bones.map((name) => skeleton.indexOf(name));
    this.tipBone = skeleton.indexOf(config.tip);
    const chain = [...this.bones, this.tipBone];
    this.links = this.bones.map((bone, i) => {
      if (skeleton.parents[chain[i + 1]] !== bone) {
        throw new Error(`链条 ${config.tip} 的 ${skeleton.names[chain[i + 1]]} 要直接接在上一节下面`);
      }
      return [...skeleton.offset[chain[i + 1]]];
    });
    this.lengths = this.links.map((link) => vec3.length(link));
    this.points = chain.map(() => [0, 0, 0]);
    this.previous = chain.map(() => [0, 0, 0]);
    this.shape = chain.map(() => [0, 0, 0]);
  }

  /** 放到动作给的形状上，不留速度。 */
  reset(pose: Pose): void {
    this.readShape(pose);
    this.shape.forEach((point, i) => {
      vec3.copy(point, this.points[i]);
      vec3.copy(point, this.previous[i]);
    });
  }

  /** pose 里先是动作给的形状，出来是带惯性的形状。 */
  update(pose: Pose, pull: ChainPull | undefined, dt: number): void {
    this.readShape(pose);
    this.integrate(dt);
    if (pull && pull.weight > 0) this.reach(pull);
    this.constrain(pose);
  }

  private readShape(pose: Pose): void {
    for (const bone of this.bones) pose.updateBone(bone);
    pose.updateBone(this.tipBone);
    [...this.bones, this.tipBone].forEach((bone, i) => vec3.copy(pose.worldPosition[bone], this.shape[i]));
  }

  private integrate(dt: number): void {
    const { damping, gravity, stiffness } = this.config;
    const keep = Math.exp(-damping * dt);
    const omega = 2 * Math.PI * stiffness * dt;
    // 隐式积分的回拉比例，刚度多大都不会发散。
    const restore = (omega * omega) / (1 + omega * omega);
    vec3.copy(this.shape[0], this.points[0]);
    for (let i = 1; i < this.points.length; i++) {
      const point = this.points[i];
      const travel = vec3.scale(vec3.sub(point, this.previous[i]), keep);
      vec3.copy(point, this.previous[i]);
      vec3.add(point, travel, point);
      point[1] -= gravity * dt * dt;
      vec3.lerp(point, this.shape[i], restore, point);
    }
  }

  private reach({ target, weight }: ChainPull): void {
    const last = this.points.length - 1;
    vec3.lerp(this.points[last], target as Vec3, clamp(weight, 0, 1), this.points[last]);
    for (let i = last - 1; i > 0; i--) placeAt(this.points[i + 1], this.points[i], this.lengths[i]);
  }

  /** 从根部往末端：每节只能在上一节朝向的 maxBend 锥内，长度固定；写回骨骼旋转。 */
  private constrain(pose: Pose): void {
    const { skeleton } = pose;
    const maxBend = this.config.maxBend * DEGREES;
    this.bones.forEach((bone, i) => {
      const parent = skeleton.parents[bone];
      const parentRotation = parent < 0 ? pose.originRotation : pose.worldRotation[parent];
      const wanted = unrotate(vec3.sub(this.points[i + 1], this.points[i]), parentRotation);
      pose.rotation[bone] = limitedTurn(this.links[i], wanted, maxBend);
      pose.updateBone(bone);
      const link = rotate(this.links[i], pose.worldRotation[bone]);
      const settled = vec3.add(pose.worldPosition[bone], link);
      // 拉直下一节的力要反作用到这一节上，不然整条链会凭空越甩越高。
      const correction = vec3.sub(settled, this.points[i + 1]);
      vec3.addScaled(this.previous[i], correction, REACTION, this.previous[i]);
      vec3.copy(settled, this.points[i + 1]);
    });
    pose.updateBone(this.tipBone);
  }
}

function placeAt(anchor: Readonly<Vec3>, point: Vec3, distance: number): void {
  const direction = vec3.sub(point, anchor as Vec3);
  const length = vec3.length(direction);
  if (length < 1e-9) return;
  vec3.addScaled(anchor as Vec3, direction, distance / length, point);
}

/** 从 from 转到 to 的最短旋转，角度不超过 limit。 */
function limitedTurn(from: Readonly<Vec3>, to: Readonly<Vec3>, limit: number): Quat {
  const axis = vec3.cross(from as Vec3, to as Vec3);
  const sine = vec3.length(axis);
  const angle = Math.atan2(sine, vec3.dot(from as Vec3, to as Vec3));
  if (sine < 1e-12) return quat.identity();
  return quat.fromAxisAngle(vec3.scale(axis, 1 / sine), Math.min(angle, limit));
}
