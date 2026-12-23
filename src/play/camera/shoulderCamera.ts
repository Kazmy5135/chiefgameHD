import {
  add,
  approach,
  clamp,
  directionOf,
  follow,
  type ReadonlyVec3,
  rightOf,
  scale,
  type Vec3,
} from '../math.ts';
import { PITCH_RANGE } from '../hunter/intent.ts';
import type { Terrain } from '../scene/terrain.ts';

/** 会动的大家伙，镜头也不许钻进去。 */
export interface Bulk {
  /** 从 from 看向 to，走到几成会碰到它们；一路没有就是 1。 */
  clearShare(from: ReadonlyVec3, to: ReadonlyVec3, margin: number): number;
}

/** 镜头每帧的结果，直接交给引擎。 */
export interface CameraView {
  readonly position: Vec3;
  readonly target: Vec3;
  readonly fovY: number;
}

/** 镜头跟的人这一帧在哪、朝哪看、多急。 */
export interface CameraSubject {
  readonly feet: ReadonlyVec3;
  readonly yaw: number;
  readonly pitch: number;
  readonly isRunning: boolean;
  /** 扛着东西、贴着墙时靠近一点。 */
  readonly isLaden: boolean;
}

/** 换第一人称只换这个，玩法不知道镜头是哪种。 */
export interface HunterCamera {
  update(subject: CameraSubject, elapsed: number): CameraView;
  /** 打中、挨打时推一下，0–1。 */
  kick(amount: number): void;
  /** 人被挪走了，镜头直接跟过去。 */
  cut(): void;
}

const HEAD = 1.62;
const SHOULDER = 0.48;
const DISTANCE = 2.9;
const RUN_DISTANCE = 3.3;
/** 抬头看时镜头最多往下绕这么多弧度，再抬头只转不沉，不会掉到脚底下。 */
const LOWEST_ORBIT = 0.42;
const FOV = 58;
const RUN_FOV = 63;
/** 抬头到顶时视野放宽这么多度，人弯腰砸下去也还在画面里。 */
const UP_FOV = 10;
/** 镜头离墙、屋顶、水面至少多远。 */
const MARGIN = 0.25;
/** 往后退时比往肩外挪时小一档：肩位正好顶着墙，再用同样的距离就一步都退不了。 */
const BACK_MARGIN = 0.2;
/** 离人近过这么多米，镜头就往人脑后收、视野放宽：再往外让，人就被挤出画面了。抬高一点，不钻进肩膀里。 */
const CROWDED = 1.3;
const LIFT = 0.1;
const CROWDED_SHOULDER = 0.25;
const CROWDED_FOV = 14;
/** 贴墙时一下拉近，离开墙慢慢退回去，1/秒。 */
const EASE_OUT = 3.5;
/** 大家伙挤过来时拉近的快慢，1/秒：它自己在动，一下到位会一跳一跳的，来不及躲开的先透掉。 */
const EASE_IN = 14;
/** 跟上人的快慢，1/秒：平着紧跟，上下台阶松一点。 */
const FOLLOW = 22;
const FOLLOW_HEIGHT = 9;

/** 越肩：人在画面左边，准星在右上，墙、屋顶和大家伙挡住时往前收。 */
export class ShoulderCamera implements HunterCamera {
  private readonly terrain: Terrain;
  private readonly bulk: Bulk;
  private anchor: Vec3 | undefined;
  private reach = DISTANCE;
  private side = SHOULDER;
  private crowd = 0;
  private fov = FOV;
  private jolt = 0;
  private clock = 0;

  constructor(terrain: Terrain, bulk: Bulk) {
    this.terrain = terrain;
    this.bulk = bulk;
  }

  kick(amount: number): void {
    this.jolt = Math.max(this.jolt, amount);
  }

  cut(): void {
    this.anchor = undefined;
    this.reach = DISTANCE;
    this.crowd = 0;
  }

  update({ feet, yaw, pitch, isRunning, isLaden }: CameraSubject, elapsed: number): CameraView {
    this.clock += elapsed;
    this.jolt *= Math.exp(-9 * elapsed);
    this.track(feet, elapsed);
    const head = add(this.anchor!, [0, HEAD, 0]);
    const forward = directionOf(yaw, pitch);
    const back = scale(directionOf(yaw, Math.min(pitch, LOWEST_ORBIT)), -1);

    const wanted = isRunning ? RUN_DISTANCE : isLaden ? DISTANCE + 0.5 : DISTANCE;
    const crowd = this.squeeze(head, yaw, scale(back, wanted), elapsed);
    // 先从头往肩外挪，再往后退；两段各查一次墙，窄地方自己收窄
    const shoulder = SHOULDER + (CROWDED_SHOULDER - SHOULDER) * crowd;
    const wide = add(head, scale(rightOf(yaw), shoulder));
    this.side = this.settle(this.side, shoulder * this.terrain.clearShare(head, wide, MARGIN), elapsed);
    const pivot = add(head, add(scale(rightOf(yaw), this.side), [0, LIFT * crowd, 0]));
    const far = add(pivot, scale(back, wanted));
    const walled = wanted * this.terrain.clearShare(pivot, far, BACK_MARGIN);
    const free = Math.min(walled, wanted * this.bulk.clearShare(pivot, far, MARGIN));
    const eased = this.reach + (free - this.reach) * follow(free < this.reach ? EASE_IN : EASE_OUT, elapsed);
    this.reach = Math.min(walled, eased);
    const position = add(pivot, scale(back, Math.max(0.15, this.reach)));
    position[1] = Math.max(position[1], this.floorUnder(position) + MARGIN);

    const raised = clamp((pitch - LOWEST_ORBIT) / (PITCH_RANGE[1] - LOWEST_ORBIT), 0, 1);
    const view = (isRunning ? RUN_FOV : FOV) + UP_FOV * raised + CROWDED_FOV * crowd;
    this.fov += (view - this.fov) * follow(5, elapsed);
    const shaken = this.shake(position, yaw);
    return { position: shaken, target: add(shaken, forward), fovY: this.fov + this.jolt * 2.5 };
  }

  /**
   * 挤到几成：0 不挤，1 贴在脑后。只看从平常的肩位能退多远，不看镜头现在在哪；
   * 不然收窄了就退得开、退开了又放宽被挡，站着不动也来回跳。
   */
  private squeeze(head: ReadonlyVec3, yaw: number, retreat: ReadonlyVec3, elapsed: number): number {
    const wide = scale(rightOf(yaw), SHOULDER);
    const from = add(head, scale(wide, this.terrain.clearShare(head, add(head, wide), MARGIN)));
    const to = add(from, retreat);
    const share = Math.min(
      this.terrain.clearShare(from, to, BACK_MARGIN),
      this.bulk.clearShare(from, to, MARGIN),
    );
    const goal = clamp(1 - (share * Math.hypot(...retreat)) / CROWDED, 0, 1);
    this.crowd += (goal - this.crowd) * follow(goal > this.crowd ? EASE_IN : EASE_OUT, elapsed);
    return this.crowd;
  }

  /** 收近一下到位，退远慢慢来。 */
  private settle(value: number, goal: number, elapsed: number): number {
    return goal < value ? goal : value + (goal - value) * follow(EASE_OUT, elapsed);
  }

  private track(feet: ReadonlyVec3, elapsed: number): void {
    if (!this.anchor || Math.hypot(feet[0] - this.anchor[0], feet[2] - this.anchor[2]) > 4) {
      this.anchor = [...feet];
      return;
    }
    const share = follow(FOLLOW, elapsed);
    this.anchor[0] += (feet[0] - this.anchor[0]) * share;
    this.anchor[2] += (feet[2] - this.anchor[2]) * share;
    this.anchor[1] += (feet[1] - this.anchor[1]) * follow(FOLLOW_HEIGHT, elapsed);
  }

  private floorUnder(position: ReadonlyVec3): number {
    const ground = this.terrain.groundAt(position)?.height ?? -Infinity;
    return Math.max(ground, this.terrain.levels.hasWater ? this.terrain.levels.water : -Infinity);
  }

  private shake(position: Vec3, yaw: number): Vec3 {
    const swing = this.jolt * 0.09;
    const [side, up] = [Math.sin(this.clock * 61) * swing, Math.sin(this.clock * 47 + 1) * swing];
    return add(add(position, scale(rightOf(yaw), side)), [0, up, 0]);
  }
}

/** 第一人称后备：主角的模型不能看时换上它。 */
export class EyeCamera implements HunterCamera {
  private jolt = 0;
  private height: number | undefined;

  kick(amount: number): void {
    this.jolt = Math.max(this.jolt, amount);
  }

  cut(): void {
    this.height = undefined;
  }

  update({ feet, yaw, pitch }: CameraSubject, elapsed: number): CameraView {
    this.jolt = approach(this.jolt, 0, elapsed * 4);
    this.height =
      (this.height ?? feet[1]) + (feet[1] - (this.height ?? feet[1])) * follow(FOLLOW_HEIGHT, elapsed);
    const forward = directionOf(yaw, clamp(pitch - this.jolt * 0.05, -1.5, 1.5));
    const position: Vec3 = [feet[0], this.height + HEAD, feet[2]];
    return { position, target: add(position, forward), fovY: 66 };
  }
}
