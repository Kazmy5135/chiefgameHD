import { WorldMatrix, type ContentLibrary, type Entity, type World } from '#engine';
import { BoilSpot, Rain, SunGleam, WaterBody, WaterDisturber } from '../components.ts';
import { rainProfileSchema, type RainProfile } from '../config/rainProfile.ts';
import { waterProfileSchema, type WaterProfile } from '../config/waterProfile.ts';

/** 与 lib/water_surface.wgsl 的 MAX_BOIL_SPOTS、simulate/wake_bodies.wgsl 的数组长度一致。 */
export const MAX_BOIL_SPOTS = 16;
export const MAX_BODIES = 32;
/** 与 water/bounce.wgsl 的 GLEAM_ITEMS 一致。 */
const MAX_GLEAMS = 8;
/** 推力相对物体速度的比例，1/秒。 */
const PUSH = 14;
const PLUNGE = 8;

/** 场景没有选雨时用它：什么都不下。 */
const NO_RAIN = 'rain/none';

type Point = readonly [x: number, y: number, z: number];

/** 一个正在推水的东西：前四个数是 x、z、半径、0，后四个是推力 x、推力 z、往下的冲击、0。 */
export type WaterPush = readonly number[];

export interface WaterBodyState {
  readonly profile: WaterProfile;
  /** 背风的圆：x、z、半径。 */
  readonly lee: readonly [x: number, z: number, radius: number];
}

/** 从 ECS 里读出水和雨需要知道的一切。 */
export class WaterScene {
  private readonly world: World;
  private readonly loadWater: (path: string) => WaterProfile;
  private readonly loadRain: (path: string) => RainProfile;
  private lastPositions = new Map<Entity, Point>();

  constructor(world: World, content: ContentLibrary) {
    this.world = world;
    this.loadWater = remember((path) => content.load(path, waterProfileSchema));
    this.loadRain = remember((path) => content.load(path, rainProfileSchema));
  }

  /** 换场景后没有「上一帧在哪」。 */
  reset(): void {
    this.lastPositions.clear();
  }

  /** 场景里没有 WaterBody 就没有水面。 */
  get body(): WaterBodyState | undefined {
    const found = only('WaterBody', this.world.query(WaterBody));
    if (!found) return undefined;
    const [entity, { profile, lee }] = found;
    const [x, , z] = this.positionOf(entity);
    return { profile: this.loadWater(profile), lee: [x, z, lee] };
  }

  get rain(): RainProfile {
    return this.loadRain(only('Rain', this.world.query(Rain))?.[1].profile ?? NO_RAIN);
  }

  /** 离相机最近的冒泡点，每个 [x, z, 半径, 强度]。 */
  boilSpots(eye: ArrayLike<number>): number[][] {
    const spots = [...this.world.query(BoilSpot)].map(([entity, { radius, strength }]) => {
      const [x, , z] = this.positionOf(entity);
      return [x, z, radius, strength];
    });
    return nearest(spots, eye, MAX_BOIL_SPOTS);
  }

  /** 离相机最近的亮斑，每个占两项：[x, z, 半径, 强度]、[散开, 最远, 0, 0]。 */
  gleams(eye: ArrayLike<number>): number[][] {
    const gleams = [...this.world.query(SunGleam)].map(([entity, { radius, strength, spread, reach }]) => {
      const [x, , z] = this.positionOf(entity);
      return [x, z, radius, strength, spread, reach, 0, 0];
    });
    return nearest(gleams, eye, MAX_GLEAMS);
  }

  /** 每帧调用一次：和上一帧比出速度，算出各自推水的力。 */
  pushes(eye: ArrayLike<number>, waterLevel: number, dt: number): WaterPush[] {
    const positions = new Map<Entity, Point>();
    const pushes: WaterPush[] = [];
    for (const [entity, disturber] of this.world.query(WaterDisturber)) {
      const position = this.positionOf(entity);
      positions.set(entity, position);
      const push = waterPush(position, this.lastPositions.get(entity), disturber, waterLevel, dt);
      if (push) pushes.push(push);
    }
    this.lastPositions = positions;
    return nearest(pushes, eye, MAX_BODIES);
  }

  private positionOf(entity: Entity): Point {
    const { current } = this.world.require(entity, WorldMatrix);
    return [current[12], current[13], current[14]];
  }
}

/** 一个场景最多一个的东西。 */
function only<T>(name: string, items: Iterable<T>): T | undefined {
  const found = [...items];
  if (found.length > 1) throw new Error(`一个场景只能有一个 ${name}`);
  return found[0];
}

/** 每帧都要问的配置，只读一次。 */
function remember<T>(load: (path: string) => T): (path: string) => T {
  const known = new Map<string, T>();
  return (path) => {
    if (!known.has(path)) known.set(path, load(path));
    return known.get(path)!;
  };
}

/** 再快也按这么快推，米/秒：触腕砸下来有十几米每秒，全算进去浪会尖得戳出来。 */
const MAX_SPEED = 12;
/** 比这还快是瞬移（换场景、跳时刻），不推水。 */
const TELEPORT_SPEED = 60;

export function waterPush(
  position: Point,
  previous: Point | undefined,
  { radius, reach, strength }: { readonly radius: number; readonly reach: number; readonly strength: number },
  waterLevel: number,
  dt: number,
): WaterPush | undefined {
  if (!previous || dt <= 0) return undefined;
  const immersion = Math.min(1, Math.max(0, 1 - (position[1] - waterLevel) / Math.max(reach, 1e-3)));
  const velocity = position.map((value, i) => (value - previous[i]) / dt);
  const speed = Math.hypot(...velocity);
  if (immersion === 0 || speed < 0.02 || speed > TELEPORT_SPEED) return undefined;
  const push = (strength * immersion * dt * Math.min(speed, MAX_SPEED)) / speed;
  return [
    position[0],
    position[2],
    radius,
    0,
    velocity[0] * push * PUSH,
    velocity[2] * push * PUSH,
    -velocity[1] * push * PLUNGE,
    0,
  ];
}

/** 每项的前两个数是 x、z。 */
function nearest<T extends readonly number[]>(items: T[], eye: ArrayLike<number>, limit: number): T[] {
  if (items.length <= limit) return items;
  const distance = ([x, z]: T): number => (x - eye[0]) ** 2 + (z - eye[2]) ** 2;
  return items.sort((a, b) => distance(a) - distance(b)).slice(0, limit);
}
