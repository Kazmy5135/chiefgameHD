import {
  bendJoint,
  clamp,
  DEGREES,
  faceBone,
  follow,
  type Ground,
  lerp,
  moveTowards,
  hingeBone,
  type Pose,
  quat,
  type Quat,
  type Rig,
  rotate,
  saturate,
  smoothstep,
  unrotate,
  type Vec3,
  vec3,
} from '../../creatures/kit.ts';
import type { HunterConfig } from '../hunterSchema.ts';
import { kneeAbove, turnKnee } from './knee.ts';
import { type FootPose, type FootShape, placeFoot } from '../stride/footPose.ts';
import { type FootWish, type Footfall, Stride, type StrideRoot } from '../stride/stride.ts';

interface Leg {
  readonly bones: Readonly<Record<'thigh' | 'shin' | 'boot' | 'toe', number>>;
  readonly lengths: readonly [number, number];
  readonly shape: FootShape;
  /** 静止时脚掌弯折处正下方，相对人。 */
  readonly rest: Vec3;
  readonly side: number;
  readonly channels: Readonly<Record<'grip' | 'out' | 'up' | 'ahead' | 'pitch' | 'turn' | 'knee', number>>;
  /** 离地悬着，听动作的。 */
  airborne: boolean;
  /** 悬空、踩地之间换的那一刻差多少，之后慢慢放掉；踩实之前要放完。 */
  readonly gap: { readonly shift: Vec3; readonly turn: Quat; elapsed: number };
  pose: FootPose;
  /** 上一步膝盖朝胯的哪边弯。 */
  kneeSide: Vec3 | undefined;
  /** 为了不插进地里抬了多高，米。 */
  raised: number;
}

const SIDES = ['l', 'r'] as const;
/** 腿最多伸到全长的几成；再直膝盖就锁死了。 */
const REACH = 0.978;
/** 踩着的脚改听动作时用多久过渡，秒。 */
const HANDOVER = 0.18;
/** 身子被腿拽低以后松回来多快，1/秒。 */
const RELEASE = 7;
/** 抬脚跟时一次加几度试。 */
const RISE_ROUNDS = 6;
/** 胯最多为够着脚降这么低，米；还不够，那只脚就不能再踩着了。 */
const MOST_DROP = 0.5;
/** 膝盖朝向：几成跟胯，其余跟脚尖。 */
const KNEE_WITH_HIP = 0.45;
/** 动作给的抓地到多少才踩下去、低到多少才离地；隔开一段，弹簧来回晃时不会连着换手。 */
const GRIP_ON = 0.7;
const GRIP_OFF = 0.4;
/** 脚踝离胯最近多少，米。 */
const NEAREST = 0.34;
/** 迈着的脚踝至少比胯低这么多，跨高台也一样，米。 */
const BELOW_HIP = 0.15;
/** 脚一步最多为躲开地面抬这么高，米。 */
const RAISE = 0.16;
/** 膝盖多粗，米。 */
const KNEE_SIZE = 0.09;

/** 两条腿：踩地听步伐，离地听动作，够不着先抬脚跟、再把胯往下拉，脚绝不滑。 */
export class HunterLegs {
  readonly stride: Stride;
  /** 踩住的脚最多差多少够不着，米；应当一直接近 0。 */
  error = 0;
  private readonly legs: readonly Leg[];
  private readonly rise: number;
  private readonly pelvis: number;
  private readonly toeOut: number;
  private drop = 0;

  constructor(rig: Rig, { stride, foot }: HunterConfig) {
    const { skeleton, channels } = rig;
    this.stride = new Stride(stride);
    this.rise = foot.rise;
    this.toeOut = stride.toeOut * DEGREES;
    this.pelvis = skeleton.parents[skeleton.indexOf('leg_l_thigh')];
    this.legs = SIDES.map((side, i) => {
      const bone = (part: string): number => skeleton.indexOf(`leg_${side}_${part}`);
      const bones = { thigh: bone('thigh'), shin: bone('shin'), boot: bone('boot'), toe: bone('toe') };
      const toe = skeleton.bindPosition[bones.toe];
      const rest: Vec3 = [toe[0], 0, toe[2]];
      const shape = {
        ankle: vec3.sub(skeleton.bindPosition[bones.boot] as Vec3, rest),
        toe: vec3.sub(toe as Vec3, rest),
        heel: foot.heel,
        tip: foot.tip,
      };
      const channel = (name: string): number => channels.indexOf(`foot_${side}.${name}`);
      return {
        bones,
        shape,
        rest,
        lengths: [vec3.length(skeleton.offset[bones.shin]), vec3.length(skeleton.offset[bones.boot])],
        side: i === 0 ? 1 : -1,
        channels: {
          grip: channel('grip'),
          out: channel('out'),
          up: channel('up'),
          ahead: channel('ahead'),
          pitch: channel('pitch'),
          turn: channel('turn'),
          knee: channels.indexOf(`knee_${side}.out`),
        },
        airborne: false,
        gap: { shift: [0, 0, 0], turn: quat.identity(), elapsed: Infinity },
        pose: placeFoot(shape, rest, { yaw: 0, pitch: 0, airborne: 0 }),
        kneeSide: undefined,
        raised: 0,
      };
    });
  }

  reset(root: StrideRoot, values: ArrayLike<number>, ground: Ground): void {
    this.stride.reset(root, this.wishes(values), ground);
    this.drop = 0;
    for (const leg of this.legs) {
      leg.airborne = false;
      leg.gap.elapsed = Infinity;
      leg.kneeSide = undefined;
    }
  }

  /** 这一步脚往哪迈。pose 是上一步的。 */
  step(pose: Pose, root: StrideRoot, values: ArrayLike<number>, ground: Ground, dt: number): Footfall[] {
    this.legs.forEach((leg, i) => {
      const airborne = values[leg.channels.grip] <= (leg.airborne ? GRIP_ON : GRIP_OFF);
      if (airborne === leg.airborne) return;
      leg.airborne = airborne;
      const { ankle, boot } = leg.pose;
      if (!airborne) {
        const ball = vec3.sub(ankle, rotate(leg.shape.ankle, boot));
        this.stride.release(i, ball, root.yaw, ground);
      }
      const next = airborne ? this.hang(leg, pose, values) : this.standing(leg, i);
      const back = quat.conjugate(this.carrier(leg, pose));
      vec3.copy(rotate(vec3.sub(ankle, next.ankle), back), leg.gap.shift);
      const turn = quat.mul(boot, quat.conjugate(next.boot));
      quat.mul(quat.mul(back, turn), quat.conjugate(back), leg.gap.turn);
      leg.gap.elapsed = 0;
    });
    return this.stride.update(root, this.wishes(values), ground, dt);
  }

  /** 身子摆好以后让腿够到脚。 */
  solve(pose: Pose, values: ArrayLike<number>, ground: Ground, dt: number): void {
    this.legs.forEach((leg, i) => {
      leg.pose = leg.airborne ? this.hang(leg, pose, values) : this.standing(leg, i, values);
      this.handOver(leg, i, pose, dt);
    });
    this.lower(pose, dt);
    this.error = 0;
    this.legs.forEach((leg, i) => {
      if (!leg.airborne) this.raiseHeel(leg, i, pose);
      if (leg.airborne || this.stride.feet[i].swing) {
        this.keepOff(leg, pose);
        this.keepAbove(leg, pose, ground);
      }
      this.bend(leg, pose, values, ground);
      const miss = vec3.distance(pose.worldPosition[leg.bones.boot], leg.pose.ankle);
      if (!leg.airborne && !this.stride.feet[i].swing) this.error = Math.max(this.error, miss);
    });
  }

  /** 膝盖此刻弯了多少度，测试用。 */
  kneeAngles(pose: Pose): number[] {
    return this.legs.map(({ bones: { thigh, shin, boot } }) => {
      const [a, b, c] = [thigh, shin, boot].map((bone) => pose.worldPosition[bone]);
      const cosine = vec3.dot(vec3.normalize(vec3.sub(b, a)), vec3.normalize(vec3.sub(c, b)));
      return Math.acos(clamp(cosine, -1, 1)) / DEGREES;
    });
  }

  /** 听步伐的脚。站住时动作还能让它踮起来：跪着的那条腿。 */
  private standing({ shape, channels }: Leg, index: number, values?: ArrayLike<number>): FootPose {
    const { point, yaw, pitch, swing } = this.stride.feet[index];
    if (!swing) {
      const wanted = values ? values[channels.pitch] : 0;
      return placeFoot(shape, point, {
        yaw,
        pitch: pitch < 0 ? pitch : Math.max(pitch, wanted),
        airborne: 0,
      });
    }
    const { progress } = swing;
    // 离地后脚尖慢慢拉直；脚尖先着地的（倒着走），落地前再放平。
    const airborne = smoothstep(Math.min(progress / 0.35, (1 - progress) / 0.2));
    return placeFoot(shape, point, { yaw, pitch, airborne });
  }

  /** 换手那一刻的差放掉几成：悬着的按时间，要踩下去的赶在落地前放完，踩实了就一点不剩。 */
  private handOver(leg: Leg, index: number, pose: Pose, dt: number): void {
    const { gap, airborne } = leg;
    gap.elapsed += dt;
    const { swing } = this.stride.feet[index];
    const done = airborne ? gap.elapsed / HANDOVER : swing?.time === undefined ? 1 : swing.progress / 0.9;
    const share = 1 - smoothstep(done);
    if (share <= 0) return;
    const carrier = this.carrier(leg, pose);
    const { ankle, boot, toe } = leg.pose;
    const part = quat.slerp(quat.identity(), gap.turn, share);
    const turn = quat.mul(quat.mul(carrier, part), quat.conjugate(carrier));
    // 靴子和脚尖可能是同一个数组，不能原地改。
    leg.pose = {
      ankle: vec3.addScaled(ankle, rotate(gap.shift, carrier), share),
      boot: quat.mul(turn, boot),
      toe: quat.mul(turn, toe),
    };
  }

  /** 差值记在谁身上：悬着的跟着胯，身子翻过去它也翻过去；要踩下去的不动。 */
  private carrier({ airborne }: Leg, pose: Pose): Quat {
    return airborne ? pose.worldRotation[this.pelvis] : quat.identity();
  }

  /** 腿折到底也就这么近；没踩住的脚再近就推开，不然膝盖会翻到另一面。 */
  private keepOff({ bones, shape, pose: foot, airborne }: Leg, pose: Pose): void {
    const hip = pose.worldPosition[bones.thigh];
    const lowest = pose.originPosition[1] + shape.ankle[1];
    if (!airborne) foot.ankle[1] = Math.min(foot.ankle[1], Math.max(lowest, hip[1] - BELOW_HIP));
    const away = vec3.sub(foot.ankle, hip);
    const distance = vec3.length(away);
    if (distance < NEAREST) vec3.addScaled(foot.ankle, away, NEAREST / distance - 1, foot.ankle);
  }

  private wishes(values: ArrayLike<number>): FootWish[] {
    return this.legs.map(({ rest, side, channels }) => ({
      rest: [rest[0] + side * values[channels.out], 0, rest[2] + values[channels.ahead]],
      turn: side * (this.toeOut + values[channels.turn] * DEGREES),
    }));
  }

  /** 悬空的脚：相对胯的位置由动作给。 */
  private hang(leg: Leg, pose: Pose, values: ArrayLike<number>): FootPose {
    const { rest, side, shape, channels } = leg;
    const hips = pose.worldRotation[this.pelvis];
    const local = [
      rest[0] + side * values[channels.out],
      values[channels.up],
      rest[2] + values[channels.ahead],
    ];
    const offset = vec3.sub(local, pose.skeleton.bindPosition[this.pelvis] as Vec3);
    const point = vec3.add(pose.worldPosition[this.pelvis], rotate(offset, hips));
    const turn = quat.fromEuler(
      values[channels.pitch] * DEGREES,
      side * (this.toeOut + values[channels.turn] * DEGREES),
      0,
      'yxz',
    );
    const boot = quat.mul(hips, turn) as Quat;
    const ankle = vec3.add(point, rotate(shape.ankle, boot));
    return { ankle, boot, toe: boot };
  }

  /** 没踩住的脚不插进地里。 */
  private keepAbove(leg: Leg, pose: Pose, ground: Ground): void {
    const { shape } = leg;
    const { ankle, boot } = leg.pose;
    const corners = [shape.toe, [0, 0, shape.tip + shape.toe[2]], [0, 0, -shape.heel]].map(
      (corner) => vec3.add(ankle, rotate(vec3.sub(corner as Vec3, shape.ankle as Vec3), boot))[1],
    );
    // 按人站的高度查：按脚的高度查，抬起来的脚会被旁边更高的台子顶上去。
    const under = ground.project([ankle[0], pose.originPosition[1], ankle[2]]).position[1];
    // 跨高台时脚下的地一步高出一大截，脚跟着抬，不能一帧弹上去。
    leg.raised = Math.min(leg.raised + RAISE, Math.max(0, under - Math.min(...corners)));
    ankle[1] += leg.raised;
  }

  /** 踩着的脚够不着：抬脚跟还不够的那部分，胯降下来。迈着的脚快落地时也算上，胯提前降。 */
  private lower(pose: Pose, dt: number): void {
    let needed = 0;
    this.legs.forEach((leg, i) => {
      if (leg.airborne) return;
      const foot = this.stride.feet[i];
      const share = foot.swing ? clamp((foot.swing.progress - 0.5) * 2, 0, 1) : 1;
      const highest = placeFoot(leg.shape, foot.point, {
        yaw: foot.yaw,
        // 脚跟先着地的那一下还翘着脚尖，抬不了脚跟。
        pitch: foot.swing || foot.pitch < 0 ? foot.pitch : Math.max(foot.pitch, this.rise),
        airborne: 0,
      });
      const excess = this.excess(leg, pose, highest.ankle) * share;
      foot.strained = !foot.swing && excess > MOST_DROP;
      needed = Math.max(needed, Math.min(excess, MOST_DROP));
    });
    // 往下是硬的，不然脚会被扯离地面；松回来慢慢松。
    this.drop = Math.max(needed, lerp(this.drop, needed, follow(RELEASE, dt)));
    if (this.drop < 1e-5) return;
    pose.shift[this.pelvis][1] -= this.drop;
    pose.updateWorld();
  }

  /** 胯要降多少，腿才够得到脚踝。 */
  private excess({ bones, lengths }: Leg, pose: Pose, ankle: Readonly<Vec3>): number {
    const hip = pose.worldPosition[bones.thigh];
    const reach = (lengths[0] + lengths[1]) * REACH;
    const flat = Math.hypot(ankle[0] - hip[0], ankle[2] - hip[2]);
    return hip[1] - ankle[1] - Math.sqrt(Math.max(0.01, reach * reach - flat * flat));
  }

  /** 还差一点的脚自己抬脚跟，抬到刚好够得着。 */
  private raiseHeel(leg: Leg, index: number, pose: Pose): void {
    const foot = this.stride.feet[index];
    if (foot.swing || foot.pitch < 0 || this.excess(leg, pose, leg.pose.ankle) <= 0) return;
    let [low, high] = [foot.pitch, Math.max(foot.pitch, this.rise)];
    for (let round = 0; round < RISE_ROUNDS; round++) {
      const pitch = (low + high) / 2;
      const tried = placeFoot(leg.shape, foot.point, { yaw: foot.yaw, pitch, airborne: 0 });
      if (this.excess(leg, pose, tried.ankle) > 0) low = pitch;
      else high = pitch;
    }
    leg.pose = placeFoot(leg.shape, foot.point, { yaw: foot.yaw, pitch: high, airborne: 0 });
    foot.pitch = moveTowards(foot.pitch, high, 6);
  }

  private bend(leg: Leg, pose: Pose, values: ArrayLike<number>, ground: Ground): void {
    const { bones, lengths, side, channels } = leg;
    const { ankle, boot, toe } = leg.pose;
    const hip = [...pose.worldPosition[bones.thigh]];
    const along = vec3.normalize(vec3.sub(ankle, hip));
    // 膝盖绕左右轴弯。照轴算而不是照「往前」算：腿往后蹬平、抬平时，往前就没有意义了。
    const outward = side * (0.12 + values[channels.knee]);
    const across = rotate([1, 0, -outward], pose.worldRotation[this.pelvis]);
    const toward = rotate([1, 0, -outward * 0.5], boot);
    // 脚和胯拧得快成直角时只听胯的，两边一样重膝盖就不知道往哪弯了。
    const agree = smoothstep(saturate(vec3.dot(toward, across) / 0.5));
    const axis = vec3.lerp(across, toward, (1 - KNEE_WITH_HIP) * agree);
    const inward = vec3.normalize(vec3.addScaled(axis, along, -vec3.dot(axis, along)));
    const front = vec3.cross(along, inward);
    const wanted = bendJoint(hip, ankle, front, lengths);
    const under = ground.project([wanted[0], pose.originPosition[1], wanted[2]]).position[1];
    // 膝盖前面是高台时不算压着地，它在台子外面。
    const floor = Math.min(under, ankle[1]) + KNEE_SIZE;
    const target = kneeAbove(floor, wanted, { hip, along, front, outward: vec3.scale(inward, side) });
    const hips = pose.worldRotation[this.pelvis];
    const before = leg.kneeSide && rotate(leg.kneeSide, hips);
    const bent = turnKnee(vec3.sub(target, hip), along, before);
    leg.kneeSide = unrotate(vec3.addScaled(bent, along, -vec3.dot(bent, along)), hips);
    const hinge = vec3.normalize(vec3.cross(vec3.addScaled(bent, along, -vec3.dot(bent, along)), along));
    hingeBone(pose, bones.thigh, bones.shin, { direction: bent, hinge });
    const shin = vec3.sub(ankle, pose.worldPosition[bones.shin]);
    hingeBone(pose, bones.shin, bones.boot, { direction: shin, hinge });
    faceBone(pose, bones.boot, boot);
    pose.updateBone(bones.toe);
    faceBone(pose, bones.toe, toe);
  }
}
