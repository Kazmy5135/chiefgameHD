import type { Position, Surface } from '#game';
import { approach, follow, type ReadonlyVec3, type Vec3 } from '../math.ts';
import type { Footprint, Terrain } from '../scene/terrain.ts';

const GRAVITY = 14;
/** 上下台阶时身子跟上地面的快慢，米/秒。 */
const STEP_SPEED = 5;
/** 被推着滑，每秒慢下来多少。 */
const FRICTION = 9;
/** 走到边沿走不动时，依次试着往两边偏这么多度，顺着边滑。 */
const SLIDES = [0, 20, -20, 40, -40, 60, -60, 78, -78].map((degrees) => (degrees * Math.PI) / 180);
/** 身子一圈的几个方向，查脚下是不是都有地。 */
const RIM = Array.from({ length: 8 }, (_, i) => {
  const angle = (i / 8) * Math.PI * 2;
  return [Math.cos(angle), Math.sin(angle)] as const;
});

/** 人的身子：位置、速度、站在哪、撞墙。不知道动作和战斗。 */
export class Body {
  readonly position: Vec3;
  readonly velocity: Vec3 = [0, 0, 0];
  /** 被撞出去的速度，单独算，慢慢停。 */
  private readonly shove: Vec3 = [0, 0, 0];
  private readonly terrain: Terrain;
  private readonly radius: number;
  private footing: Footprint | undefined;
  /** 最近一次四面都有地的地方，掉进水里从这爬上来。 */
  private readonly firm: Vec3;

  constructor(terrain: Terrain, position: Position, radius: number) {
    this.terrain = terrain;
    this.radius = radius;
    this.position = [...position];
    this.firm = [...position];
    this.place(position);
  }

  place(position: Position): void {
    const ground = this.terrain.groundAt([position[0], position[1] + 0.3, position[2]]);
    if (!ground)
      throw new Error(`(${position.map((value) => value.toFixed(1)).join(', ')}) 脚下没有能站的地方`);
    this.footing = ground;
    set(this.position, [position[0], ground.height, position[2]]);
    set(this.firm, this.position);
    this.halt();
  }

  halt(): void {
    this.velocity.fill(0);
    this.shove.fill(0);
  }

  get isGrounded(): boolean {
    return (
      this.footing !== undefined && this.position[1] - this.footing.height < 0.7 && this.velocity[1] <= 0
    );
  }

  get surface(): Surface {
    return this.footing?.surface ?? 'water';
  }

  get isWading(): boolean {
    return this.footing !== undefined && this.terrain.depthAt(this.footing.height) > 0.02;
  }

  /** 脚过了水面，底下又没有踩得到的。 */
  get isDrowned(): boolean {
    return !this.footing && this.position[1] < this.terrain.levels.water;
  }

  /** 撞一下：push 是世界坐标的速度，往上的让人离地。 */
  push([x, y, z]: ReadonlyVec3): void {
    this.shove[0] += x;
    this.shove[2] += z;
    if (y > 0) this.velocity[1] = Math.max(this.velocity[1], y);
  }

  /** wish 是水平想走多快；response 是跟得多紧。mayFall 时边沿拦不住（翻滚）。 */
  update(wish: readonly [number, number], response: number, mayFall: boolean, dt: number): void {
    // 半空里使不上劲，水里拖着走不远
    const share = follow(this.isGrounded || this.isDrowned ? response : response * 0.15, dt);
    this.velocity[0] += (wish[0] - this.velocity[0]) * share;
    this.velocity[2] += (wish[1] - this.velocity[2]) * share;
    const [dx, dz] = [this.velocity[0] * dt, this.velocity[2] * dt];
    const isShoved = Math.hypot(this.shove[0], this.shove[2]) > 0.5;
    if (Math.hypot(dx, dz) > 1e-6 && !this.walk(dx, dz, mayFall || isShoved || !this.isGrounded)) {
      this.velocity[0] = this.velocity[2] = 0;
    }
    if (isShoved) this.shift(this.shove[0] * dt, this.shove[2] * dt);
    this.slowShove(dt);
    this.settle(dt);
  }

  /** 轻轻挤开一点，边沿和墙照样拦着。 */
  nudge(dx: number, dz: number): void {
    this.walk(dx, dz, false);
  }

  /** 最近踩实的地方。 */
  get lastFirm(): ReadonlyVec3 {
    return this.firm;
  }

  /** 从水里爬回最近踩实的地方。 */
  climbBack(): void {
    this.place(this.firm);
  }

  private walk(dx: number, dz: number, mayFall: boolean): boolean {
    if (mayFall) return this.shift(dx, dz);
    const support = this.support(this.position);
    for (const angle of SLIDES) {
      const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
      const [x, z] = [(dx * cos - dz * sin) * cos, (dx * sin + dz * cos) * cos];
      const next = this.terrain.pushOut(
        [this.position[0] + x, this.footY, this.position[2] + z],
        this.radius,
      );
      const ground = this.terrain.groundAt(next);
      // 已经站在沿上（被推过来的）也要走得回去，所以只要求不比现在更悬空
      if (!ground || this.support(next) < Math.min(support, RIM.length)) continue;
      this.stand(next, ground);
      return true;
    }
    return false;
  }

  /** 不管边沿，直接挪；墙还是挡得住。 */
  private shift(dx: number, dz: number): boolean {
    const next = this.terrain.pushOut(
      [this.position[0] + dx, this.footY, this.position[2] + dz],
      this.radius,
    );
    this.stand(next, this.terrain.groundAt(next));
    return true;
  }

  private stand([x, , z]: ReadonlyVec3, ground: Footprint | undefined): void {
    this.position[0] = x;
    this.position[2] = z;
    this.footing = ground;
    if (ground && this.support(this.position) === RIM.length) set(this.firm, [x, ground.height, z]);
  }

  /** 查地面用的脚底高度：上台阶时身子还没跟上去，按已经踩着的算。 */
  private get footY(): number {
    return this.footing && this.isGrounded ? this.footing.height : this.position[1];
  }

  private support([x, , z]: ReadonlyVec3): number {
    const y = this.footY;
    return RIM.filter(
      ([right, forward]) =>
        this.terrain.groundAt([x + right * this.radius, y, z + forward * this.radius]) !== undefined,
    ).length;
  }

  private slowShove(dt: number): void {
    const speed = Math.hypot(this.shove[0], this.shove[2]);
    const kept =
      speed < 1e-3 ? 0 : Math.max(0, 1 - ((this.isGrounded ? FRICTION : 1) * dt * 1.6) / Math.max(speed, 1));
    this.shove[0] *= kept;
    this.shove[2] *= kept;
  }

  private settle(dt: number): void {
    const { footing, position, velocity } = this;
    if (footing && velocity[1] <= 0 && Math.abs(position[1] - footing.height) < 0.7) {
      position[1] = approach(position[1], footing.height, STEP_SPEED * dt);
      velocity[1] = 0;
      return;
    }
    velocity[1] -= GRAVITY * dt;
    position[1] += velocity[1] * dt;
    if (footing && position[1] <= footing.height) {
      position[1] = footing.height;
      velocity[1] = 0;
    }
    position[1] = Math.max(position[1], this.terrain.levels.water - 1.2);
  }
}

function set(target: Vec3, [x, y, z]: ReadonlyVec3): void {
  target[0] = x;
  target[1] = y;
  target[2] = z;
}
