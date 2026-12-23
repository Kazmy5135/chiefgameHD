import { findGround, isSolid, Transform, waterDepthAt, WorldMatrix, type Engine, type Entity } from '#engine';
import { Hunter } from '../../plugins/creatures/index.ts';
import { adaptExposure, exposureOffsetAt, PlayerStart } from '../../plugins/world/index.ts';
import { directionOf, gazeBetween, turnGaze, type Gaze } from './gaze.ts';
import { isIdle, type MoveIntent, type ViewInput } from './input.ts';
import { Walker, type Terrain } from './walker.ts';

/** 看效果图的固定机位、随便飞、在栈道上走。 */
export type ViewMode = 'shot' | 'fly' | 'walk';

type Point = readonly [number, number, number];

const FLY_SPEED = 5;
const FLY_FAST_FACTOR = 4;
const WALK_FOV = 60;
/** 台面 0.5 到水下路 -0.12 差 0.62，要跨得上去。 */
const STEP_HEIGHT = 0.65;

/** 决定镜头在哪。在固定机位上一动鼠标或方向键，就从那里飞起来。 */
export class ViewController {
  private readonly engine: Engine;
  private readonly input: ViewInput;
  private readonly terrain: Terrain;
  private walker: Walker | undefined;
  /** 走路的人在场景里的替身，怪物看得见的就是它；没在走就没有。 */
  private hunter: Entity | undefined;
  private gaze: Gaze;
  private currentMode: ViewMode = 'shot';
  private currentShot: string;

  constructor(engine: Engine, input: ViewInput, shot: string) {
    this.engine = engine;
    this.input = input;
    this.terrain = {
      groundAt: (position) => findGround(engine.world, position, STEP_HEIGHT)?.height,
      isSolid: (position) => isSolid(engine.world, position),
      waterDepthAt: (y) => waterDepthAt(engine.weather, y),
    };
    this.currentShot = shot;
    this.gaze = this.gazeOfCamera();
  }

  get mode(): ViewMode {
    return this.currentMode;
  }

  /** 正对着哪个机位；飞起来或走路时没有。 */
  get shot(): string | undefined {
    return this.currentMode === 'shot' ? this.currentShot : undefined;
  }

  /** 切到机位，返回这张效果图画的是一轮天气的第几秒。 */
  selectShot(name: string): number {
    const { weatherTime } = this.engine.selectShot(name);
    this.leaveWalk();
    this.currentMode = 'shot';
    this.currentShot = name;
    this.gaze = this.gazeOfCamera();
    return weatherTime;
  }

  fly(): void {
    this.leaveWalk();
    this.currentMode = 'fly';
  }

  walk(): void {
    const { position, forward } = this.playerStart();
    this.leaveWalk();
    this.walker = new Walker(this.terrain, position);
    this.hunter = this.spawnHunter(position);
    this.gaze = gazeBetween([0, 0, 0], forward);
    this.currentMode = 'walk';
    this.input.lockPointer();
  }

  /** 走路时按 Esc 放开过鼠标，点一下画面再锁上。 */
  resumeWalk(): void {
    this.input.lockPointer();
  }

  update(elapsed: number): void {
    const intent = this.input.take();
    if (isIdle(intent) && this.currentMode === 'shot') return;
    if (this.currentMode === 'shot') this.currentMode = 'fly';
    this.gaze = turnGaze(this.gaze, intent.turn);
    if (this.walker) {
      this.walker.update(elapsed, this.gaze.yaw, intent);
      if (this.hunter !== undefined)
        this.engine.world.require(this.hunter, Transform).position.set(this.walker.feet);
      this.place(this.walker.eye, WALK_FOV, elapsed);
    } else {
      this.place(this.flown(elapsed, intent), this.engine.camera.fovY, elapsed);
    }
  }

  private flown(elapsed: number, { right, up, forward, isFast }: MoveIntent): Point {
    const [x, y, z] = this.engine.camera.position;
    const [dx, dy, dz] = directionOf(this.gaze);
    const [sideX, sideZ] = [Math.cos(this.gaze.yaw), Math.sin(this.gaze.yaw)];
    const distance = FLY_SPEED * elapsed * (isFast ? FLY_FAST_FACTOR : 1);
    return [
      x + (dx * forward + sideX * right) * distance,
      y + (dy * forward + up) * distance,
      z + (dz * forward + sideZ * right) * distance,
    ];
  }

  private place(position: Point, fovY: number, elapsed: number): void {
    const direction = directionOf(this.gaze);
    const target: Point = [
      position[0] + direction[0],
      position[1] + direction[1],
      position[2] + direction[2],
    ];
    const { world, camera } = this.engine;
    const wanted = exposureOffsetAt(world, position);
    const exposureOffset = adaptExposure(camera.exposureOffset, wanted, elapsed);
    this.engine.camera = { position, target, fovY, exposureOffset };
  }

  private spawnHunter(position: Point): Entity {
    const { world } = this.engine;
    const entity = world.create();
    world.set(entity, Transform, Transform.schema.parse({ position }));
    world.set(entity, Hunter, Hunter.schema.parse({}));
    return entity;
  }

  private leaveWalk(): void {
    this.walker = undefined;
    if (this.hunter !== undefined) this.engine.world.destroy(this.hunter);
    this.hunter = undefined;
    this.input.releasePointer();
  }

  private gazeOfCamera(): Gaze {
    const { position, target } = this.engine.camera;
    return gazeBetween(position, target);
  }

  private playerStart(): { position: Point; forward: Point } {
    const [start] = this.engine.world.query(PlayerStart, WorldMatrix);
    if (!start) throw new Error('场景里没有 PlayerStart，不知道从哪里开始走');
    const { current } = start[2];
    return {
      position: [current[12], current[13], current[14]],
      forward: [current[8], current[9], current[10]],
    };
  }
}
