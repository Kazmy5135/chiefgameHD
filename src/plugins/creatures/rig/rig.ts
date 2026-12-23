import type { SpringTuning } from '../dynamics/springBank.ts';
import { DEGREES, follow } from '../math/scalar.ts';
import { quat, type Vec3, vec3 } from '../math/vector.ts';
import { homeDirection } from '../modules/tentacleShape.ts';
import {
  boneNames,
  TENTACLE_ANTISYMMETRIC,
  TENTACLE_CHANNELS,
  TENTACLE_DIRECT,
  type TentacleConfig,
} from '../modules/tentacleSchema.ts';
import { ChannelLayout } from './channels.ts';
import { Cone } from './cones.ts';
import { isLeft, mirrorName, withRightSide } from './mirror.ts';
import type { Pose } from './pose.ts';
import type { AimConfig, ChainConfig, GraspConfig, LegConfig, LegType, RigConfig } from './rigSchema.ts';
import type { Skeleton } from './skeleton.ts';

interface Channel {
  readonly name: string;
  readonly min: number;
  readonly max: number;
  readonly rest: number;
  readonly spring: string;
  readonly delay?: number;
}

/** shapes 里的一根骨头，通道到 1 时的转角和位移。 */
interface ShapedBone {
  readonly channel: number;
  readonly bone: number;
  readonly axis: Vec3;
  readonly degrees: number;
  readonly move: Vec3;
}

interface DegreeOfFreedom {
  readonly channel: number;
  readonly bone: number;
  readonly axis: Vec3;
  readonly kind: 'rotate' | 'move' | 'scale';
  readonly rate: boolean;
}

/** 每种怪都有的通道：动作数据靠它们驱动整个身体在地上的移动。 */
const COMMON: readonly Channel[] = [
  { name: 'root.forward', min: -20, max: 20, rest: 0, spring: 'instant' },
  { name: 'root.side', min: -20, max: 20, rest: 0, spring: 'instant' },
  /** 动作期间行为给的移动还算几成。 */
  { name: 'root.steer', min: 0, max: 1, rest: 1, spring: 'instant' },
  /** 动作期间还跟着目标转身几成；打出去的一刻归零，让人躲得开。 */
  { name: 'root.track', min: 0, max: 1, rest: 1, spring: 'instant' },
  /** 动作播放和动作自带位移的快慢，1 是原速。 */
  { name: 'tempo', min: 0.2, max: 2, rest: 1, spring: 'instant' },
  { name: 'life', min: 0, max: 4, rest: 1, spring: 'default' },
  { name: 'stance.spread', min: 0.2, max: 2, rest: 1, spring: 'instant' },
  /** 1 时踩着的脚一步不挪，够不着就拽身体；迈到一半的先落下。 */
  { name: 'stance.lock', min: 0, max: 1, rest: 0, spring: 'instant' },
];

/** 每条腿自带的通道，`leg_<名>.` 开头。 */
const LEG: readonly Channel[] = [
  /** 1 抓地，0 离地；离地时脚停在静止位置加下面三个偏移，单位米。 */
  { name: 'grip', min: 0, max: 1, rest: 1, spring: 'instant' },
  { name: 'out', min: -3, max: 3, rest: 0, spring: 'default' },
  { name: 'up', min: -3, max: 3, rest: 0, spring: 'default' },
  { name: 'along', min: -3, max: 3, rest: 0, spring: 'default' },
  /** 离地时末节比 tipAngle 再往下、往里扣多少度。 */
  { name: 'curl', min: -180, max: 180, rest: 0, spring: 'default' },
  /** 离地时乱蹬的幅度，米。 */
  { name: 'flail', min: 0, max: 2, rest: 0, spring: 'default' },
];

/** 转速低于它算停了，度/秒；停下后回到整圈的快慢，1/秒。 */
const IDLE_SPIN = 20;
const SPIN_SETTLE = 12;
/** 弹簧跟不上固定步长时等于直接到位；速度、开关类通道用它。 */
const INSTANT: SpringTuning = { frequency: 30, damping: 1, response: 2 };

/** 配置加骨架编译出来的绑定：所有名字都已换成下标，左右已展开。 */
export class Rig {
  readonly skeleton: Skeleton;
  readonly channels: ChannelLayout;
  readonly min: Float64Array;
  readonly max: Float64Array;
  readonly rest: Float64Array;
  readonly tunings: readonly SpringTuning[];
  /** 动作数据在这个通道上晚多少秒生效，从根到尖一节节传出去靠它。 */
  readonly delays: Float64Array;
  readonly legs: ReadonlyMap<string, LegConfig>;
  readonly legTypes: Readonly<Record<string, LegType>>;
  readonly aims: ReadonlyMap<string, AimConfig>;
  readonly chains: ReadonlyMap<string, ChainConfig>;
  readonly grasps: ReadonlyMap<string, GraspConfig>;
  readonly tentacles: ReadonlyMap<string, TentacleConfig>;
  /** 左右镜像动作时，这些通道的值要取反（绕竖轴转、左右平移等）。 */
  readonly antisymmetric: ReadonlySet<string>;
  private readonly dofs: readonly DegreeOfFreedom[];
  private readonly shaped: readonly ShapedBone[];
  private readonly cones: readonly Cone[];

  constructor(config: RigConfig, skeleton: Skeleton) {
    this.skeleton = skeleton;
    this.legTypes = config.legTypes;
    this.legs = withRightSide(config.legs);
    this.aims = withRightSide(config.aims);
    this.chains = withRightSide(config.chains);
    this.grasps = withRightSide(config.grasps);
    this.tentacles = withRightSide(config.tentacles);

    const dofs = expandDofs(config.dofs);
    const channels = this.collectChannels(config, dofs);
    this.channels = new ChannelLayout(channels.map(({ name }) => name));
    this.min = Float64Array.from(channels, ({ min }) => min);
    this.max = Float64Array.from(channels, ({ max }) => max);
    this.rest = Float64Array.from(channels, ({ rest }) => rest);
    this.delays = Float64Array.from(channels, ({ delay }) => delay ?? 0);
    this.tunings = channels.map(({ name, spring }) => {
      const tuning = spring === 'instant' ? INSTANT : config.springs[spring];
      if (!tuning) throw new Error(`通道 ${name} 用了没定义的弹簧 ${spring}`);
      return tuning;
    });
    this.dofs = [...dofs].map(([name, { bone, rotate, move, rate }]) => ({
      channel: this.channels.indexOf(name),
      bone: skeleton.indexOf(bone),
      axis: vec3.normalize(rotate ?? move ?? [0, 0, 0]),
      kind: rotate ? 'rotate' : move ? 'move' : 'scale',
      rate,
    }));
    this.shaped = Object.entries(config.shapes).flatMap(([name, { bones }]) =>
      Object.entries(bones).map(([bone, { axis, degrees, move }]) => ({
        channel: this.channels.indexOf(name),
        bone: skeleton.indexOf(bone),
        axis: vec3.normalize(axis),
        degrees,
        move,
      })),
    );
    this.cones = Object.entries(config.cones).map(
      ([bone, cone]) => new Cone(bone, cone, skeleton, this.channels),
    );
    this.antisymmetric = new Set([
      'root.side',
      ...[...dofs].filter(([name, value]) => isAntisymmetric(name, value)).map(([name]) => name),
      ...[...this.tentacles.keys()]
        .filter((id) => mirrorName(id) === id)
        .flatMap((id) => TENTACLE_ANTISYMMETRIC.map((channel) => `${id}.${channel}`)),
    ]);
  }

  /** 把转速类通道累加成角度，写进 turned（每只怪自己一份，按通道下标）。 */
  spin(values: ArrayLike<number>, turned: Float64Array, dt: number): void {
    for (const { channel, rate } of this.dofs) {
      if (!rate) continue;
      const angle = turned[channel] + values[channel] * dt;
      const rest = Math.round(angle / 360) * 360;
      const idle = Math.abs(values[channel]) < IDLE_SPIN;
      turned[channel] = idle ? angle + (rest - angle) * follow(SPIN_SETTLE, dt) : angle;
    }
  }

  /** 把通道值变成骨骼的局部位移和旋转。同一根骨头的多个自由度按配置里的先后由外到内。 */
  apply(values: ArrayLike<number>, turned: ArrayLike<number>, pose: Pose): void {
    pose.resetLocal();
    for (const { channel, bone, axis, degrees, move } of this.shaped) {
      const value = values[channel];
      vec3.addScaled(pose.shift[bone], move, value, pose.shift[bone]);
      const turn = quat.fromAxisAngle(axis, value * degrees * DEGREES);
      quat.mul(pose.rotation[bone], turn, pose.rotation[bone]);
    }
    for (const { channel, bone, axis, kind, rate } of this.dofs) {
      const value = rate ? turned[channel] : values[channel];
      if (kind === 'move') vec3.addScaled(pose.shift[bone], axis, value, pose.shift[bone]);
      else if (kind === 'scale') pose.scale[bone] *= 1 + value;
      else {
        const turn = quat.fromAxisAngle(axis, value * DEGREES);
        quat.mul(pose.rotation[bone], turn, pose.rotation[bone]);
      }
    }
    for (const cone of this.cones) cone.apply(values, pose);
  }

  private collectChannels(config: RigConfig, dofs: ReadonlyMap<string, Dof>): Channel[] {
    const params = Object.entries(config.params).flatMap(([name, { range, rest, spring }]) => {
      const channel = { name, min: range[0], max: range[1], rest, spring };
      return isLeft(name) ? [channel, { ...channel, name: mirrorName(name) }] : [channel];
    });
    const shapes = Object.entries(config.shapes).map(([name, { rest, spring }]) => {
      return { name, min: 0, max: 1, rest, spring };
    });
    return [
      ...COMMON,
      ...params,
      ...shapes,
      ...[...dofs].map(([name, { range, spring, delay }]) => {
        if (range[0] > 0 || range[1] < 0) throw new Error(`自由度 ${name} 的范围要包含 0，也就是静止姿态`);
        return { name, min: range[0], max: range[1], rest: 0, spring, delay };
      }),
      ...[...this.legs.keys()].flatMap((leg) =>
        LEG.map((channel) => ({ ...channel, name: `${leg}.${channel.name}` })),
      ),
      ...[...this.tentacles].flatMap(([id, tentacle]) => this.tentacleChannels(id, tentacle)),
    ];
  }

  /** 仰角的静止值取自骨架，什么都不写时腕就照模型的方向伸着。 */
  private tentacleChannels(id: string, config: TentacleConfig): Channel[] {
    const [, second] = boneNames(config);
    const { elevation } = homeDirection(this.skeleton.offset[this.skeleton.indexOf(second)]);
    return TENTACLE_CHANNELS.map((channel) => ({
      ...channel,
      name: `${id}.${channel.name}`,
      rest: channel.name === 'pitch' ? elevation : channel.rest,
      spring: TENTACLE_DIRECT.includes(channel.name) ? 'instant' : config.spring,
    }));
  }
}

type Dof = RigConfig['dofs'][string];

/** 左侧的配置再生成一份右侧的；已经写了右侧就用写的。 */
function expandDofs(dofs: RigConfig['dofs']): Map<string, Dof> {
  const result = new Map(Object.entries(dofs));
  for (const [name, dof] of Object.entries(dofs)) {
    const other = mirrorName(name);
    if (!isLeft(name) || result.has(other)) continue;
    result.set(other, {
      ...dof,
      bone: mirrorName(dof.bone),
      // 转轴是轴向量，左右镜像时 y、z 取反；平移方向是普通向量，只有 x 取反。
      rotate: dof.rotate && [dof.rotate[0], -dof.rotate[1], -dof.rotate[2]],
      move: dof.move && [-dof.move[0], dof.move[1], dof.move[2]],
    });
  }
  return result;
}

function isAntisymmetric(name: string, { rotate, move }: Dof): boolean {
  if (mirrorName(name) !== name) return false;
  if (move) return Math.abs(move[0]) > 0.5;
  return rotate !== undefined && Math.abs(rotate[0]) < 0.5;
}
