import type { MoveIntent } from './input.ts';

type Point = readonly [number, number, number];

/** 走路要问场景的几件事。 */
export interface Terrain {
  /** 脚下能站的高度；没有就是深水。 */
  groundAt(position: Point): number | undefined;
  /** 这一点在不在柱子、墙这样的实心东西里。 */
  isSolid(position: Point): boolean;
  /** 高度 y 的地方水有多深，米。 */
  waterDepthAt(y: number): number;
}

// 设定 2.1：走 3.0，跑 4.8，蹚水下路乘 0.85
const WALK_SPEED = 3;
const RUN_SPEED = 4.8;
const WADE_FACTOR = 0.85;
const EYE_HEIGHT = 1.65;
const BODY_RADIUS = 0.25;
/** 在这个高度查有没有撞墙，约在腰上。 */
const WAIST_HEIGHT = 1;
/** 起步、停步、上下台阶跟上目标的快慢，1/秒。 */
const ACCELERATION = 10;
const STEP_SMOOTHING = 12;
const STRIDE = 1.5;
const BOB_HEIGHT = 0.022;

/** 身子一圈的八个方向，和正中一点一起查。 */
const RIM = Array.from({ length: 8 }, (_, i) => {
  const angle = (i / 8) * Math.PI * 2;
  return [Math.cos(angle) * BODY_RADIUS, Math.sin(angle) * BODY_RADIUS] as const;
});

/** 第一人称走路：踩着台面走，走不下深水，也穿不过墙；碰到边沿顺着滑。 */
export class Walker {
  private standing: Point;
  private readonly velocity: [number, number] = [0, 0];
  /** 眼睛跟着的地面高度，上下台阶时平滑过去。 */
  private smoothedGround: number;
  private walked = 0;
  private readonly terrain: Terrain;

  constructor(terrain: Terrain, start: Point) {
    this.terrain = terrain;
    this.standing = [start[0], terrain.groundAt(start) ?? start[1], start[2]];
    this.smoothedGround = this.standing[1];
  }

  /** 脚底。 */
  get feet(): Point {
    return this.standing;
  }

  get eye(): Point {
    const speed = Math.hypot(...this.velocity) / WALK_SPEED;
    const bob = Math.sin((this.walked / STRIDE) * Math.PI * 2) * BOB_HEIGHT * Math.min(speed, 1);
    return [this.standing[0], this.smoothedGround + EYE_HEIGHT + bob, this.standing[2]];
  }

  update(elapsed: number, yaw: number, { right, forward, isFast }: MoveIntent): void {
    const length = Math.max(1, Math.hypot(right, forward));
    const wading = this.terrain.waterDepthAt(this.standing[1]) > 0 ? WADE_FACTOR : 1;
    const speed = ((isFast ? RUN_SPEED : WALK_SPEED) * wading) / length;
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const wanted = [(right * cos + forward * sin) * speed, (right * sin - forward * cos) * speed];
    const follow = 1 - Math.exp(-ACCELERATION * elapsed);
    this.velocity[0] += (wanted[0] - this.velocity[0]) * follow;
    this.velocity[1] += (wanted[1] - this.velocity[1]) * follow;

    const [dx, dz] = [this.velocity[0] * elapsed, this.velocity[1] * elapsed];
    // 直着走不通就只走一个方向，贴着边沿滑过去
    if (!this.tryMove(dx, dz) && !this.tryMove(dx, 0) && !this.tryMove(0, dz)) this.velocity.fill(0);
    this.smoothedGround +=
      (this.standing[1] - this.smoothedGround) * (1 - Math.exp(-STEP_SMOOTHING * elapsed));
  }

  private tryMove(dx: number, dz: number): boolean {
    const [x, y, z] = [this.standing[0] + dx, this.standing[1], this.standing[2] + dz];
    const ground = this.terrain.groundAt([x, y, z]);
    if (ground === undefined) return false;
    const isClear = RIM.every(
      ([offsetX, offsetZ]) =>
        this.terrain.groundAt([x + offsetX, y, z + offsetZ]) !== undefined &&
        !this.terrain.isSolid([x + offsetX, ground + WAIST_HEIGHT, z + offsetZ]),
    );
    if (!isClear) return false;
    this.standing = [x, ground, z];
    this.walked += Math.hypot(dx, dz);
    return true;
  }
}
