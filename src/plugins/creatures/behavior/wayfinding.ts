import { reachable } from '../creature/obstacles.ts';
import { findRoute } from '../creature/routes.ts';
import type { SlotPose } from '../creature/slots.ts';
import type { Surroundings } from '../creature/surroundings.ts';
import { horizontalDistance, rotate, UP, type Vec3, vec3, yawDirection, yawOf } from '../math/vector.ts';
import type { MoveIntent } from '../creature/mover.ts';
import { type Actor, type Situation, STAY } from './situation.ts';
import { facingFor, type Heading, yawToTarget } from './steering.ts';

/** 隔多久重新找一次路，秒；走不通的隔久些再看，那种要把四周都找遍。 */
const RECHECK = 0.4;
const RETRY = 0.8;
/** 离拐点这么近就往下一处走，米。 */
const PASSING = 0.2;
/** 头顶朝上不到这么多，算趴在墙上。 */
const WALL = 0.5;
/** 从墙上下来，大约落在墙外多远，米。 */
const OFF_WALL = 0.6;

/** 记着一条路，隔一阵重新找。谁要走、谁要问走不走得通，各拿一个。 */
export class Wayfinder {
  private route: Vec3[] | undefined;
  private left = 0;
  /** 绕路最多比直线多走几米；不写就是 findRoute 平常那么远。 */
  private readonly detour: number | undefined;

  constructor(detour?: number) {
    this.detour = detour;
  }

  forget(): void {
    this.left = 0;
  }

  /** 从 from 往 goal 去，眼下该朝哪走：直着能到就是 goal，要绕就是下一个拐点；走不通就没有。 */
  next({ actor, world, dt }: Situation, goal: Readonly<Vec3>, from: Vec3): Vec3 | undefined {
    this.left -= dt;
    if (this.left <= 0) {
      this.route = findRoute(from, goal, actor, world, this.detour);
      this.left = this.route ? RECHECK : RETRY;
    }
    const { route } = this;
    if (!route) return undefined;
    while (route.length > 1 && horizontalDistance(route[0], from) < PASSING) route.shift();
    return route.length > 1 ? route[0] : [...goal];
  }
}

/** 拐点上不减速，照原来的快慢拐过去。 */
export function passBy(situation: Situation, corner: Vec3, speed: number, heading: Heading): MoveIntent {
  const offset = vec3.sub(corner, situation.actor.mover.position);
  offset[1] = 0;
  const velocity = vec3.scale(vec3.normalize(offset), speed);
  return { velocity, facing: facingFor(situation, offset, heading) };
}

/** 有东西挡着人时怎么走：绕得过去就绕，绕不过去就停下看着他，不顶着墙跑。直着能到的不管，返回空。 */
export function goAround(
  finder: Wayfinder,
  situation: Situation,
  speed: number,
  heading: Heading,
): MoveIntent | undefined {
  const { actor, target } = situation;
  if (!target) return undefined;
  const corner = finder.next(situation, target.position, actor.mover.position);
  if (!corner) return { ...STAY, facing: yawToTarget(situation) };
  const isStraight = horizontalDistance(corner, target.position) < 1e-6;
  return isStraight ? undefined : passBy(situation, corner, speed, heading);
}

/** 趴在墙上时墙朝外的方向；没趴着就没有。 */
export function offWall({ rotation }: Actor['mover']): number | undefined {
  const away = rotate(UP, rotation);
  return away[1] < WALL && away[1] > -WALL ? yawOf(away) : undefined;
}

/**
 * 从这儿出去先踩在哪：站着的就在脚下；挂着的落到底下，趴墙的落在墙外；
 * 写了 ahead 的先挪到管口，再往前那么远。
 */
export function wayOut(actor: Actor, world: Surroundings, ahead?: number): Vec3 {
  const { mode, position, yaw, railTip } = actor.mover;
  if (mode === 'walk') return position;
  if (ahead !== undefined) {
    return footingAt(vec3.addScaled(railTip, yawDirection(yaw), ahead), railTip, actor, world);
  }
  const heading = offWall(actor.mover);
  if (heading === undefined) return footingAt(position, position, actor, world);
  return footingAt(vec3.addScaled(position, yawDirection(heading), OFF_WALL), position, actor, world);
}

/** 要钻进、跳上一处位置，先站到它前面的地上：钉眼的墙外、管口的前头。 */
export function standBefore(
  { position, up, forward }: SlotPose,
  stop: number,
  { ground }: Surroundings,
): Vec3 {
  const outward = Math.abs(up[1]) < WALL ? up : forward;
  return ground.project(vec3.addScaled(position as Vec3, yawDirection(yawOf(outward)), stop)).position;
}

/** 从 from 跳到 point 那边踩在哪：地面上，不进柱子、不翻到墙那边。 */
export function footingAt(
  point: Vec3,
  from: Readonly<Vec3>,
  { girth }: Actor,
  { ground, solids = [] }: Surroundings,
): Vec3 {
  const landing = ground.project(point).position;
  return ground.project(reachable(from, landing, girth, solids)).position;
}
