import { Animator, Solid } from '#engine';
import type { CutsceneConfig, LevelConfig } from '../config/level.ts';
import { planar } from '../math.ts';
import type { Run } from '../run.ts';
import { findNamed } from '../scene/named.ts';

/** 走出门时离终点这么近就算到，米；这么久还没走到也交回，秒。 */
const ARRIVED = 0.3;
const GIVE_UP = 4;
/** 拽 Boss 下来：落地以后再看这么久；一直没落地，最多看这么久，秒。 */
const LINGER = 1;
const LONGEST_DRAG = 9;

type Scene = 'enter' | 'drag' | 'weigh';

/** 开场推门、拽 Boss 下来、结账过秤：镜头固定，人不听使唤，演完交回。 */
export class Cutscenes {
  /** 这会儿镜头该在的地方；没在演就没有。 */
  view: CutsceneConfig | undefined;
  private readonly run: Run;
  private readonly level: LevelConfig;
  private clock = 0;
  private current: Scene | undefined;
  private landedFor = 0;
  /** 这一次拽已经看过了：中途跳过的不再从头演。 */
  private hasWatched = false;
  private finish: () => void = () => undefined;

  constructor(run: Run) {
    this.run = run;
    this.level = run.level;
  }

  get isWeighing(): boolean {
    return this.current === 'weigh';
  }

  /** 门转开，人自己走出来。 */
  enter(): void {
    const { gate } = this.level;
    this.begin('enter', gate.view, () => undefined);
    this.play(gate.entity, gate.clip);
  }

  /** 正看着 Boss 被拽下来，人站着不动，也不该挨打。 */
  get isDragging(): boolean {
    return this.current === 'drag';
  }

  /** view 是 Boss 正被拽着时镜头该在的地方，落了地就没有；每步都告诉它。 */
  watchDrag(view: CutsceneConfig | undefined, dt: number): void {
    if (view && !this.current && !this.hasWatched) {
      this.hasWatched = true;
      this.landedFor = 0;
      this.begin('drag', view, () => undefined);
    }
    if (!view && this.current !== 'drag') this.hasWatched = false;
    if (this.current === 'drag' && !view) this.landedFor += dt;
  }

  /** 肉挂上秤，指针转到头再结账。 */
  weigh(prefab: string, onDone: () => void): void {
    const { scale } = this.level;
    this.begin('weigh', scale.view, onDone);
    this.play(scale.entity, scale.clip);
    const { world, spawn, body } = this.run;
    body.place(scale.stand.position);
    this.run.facing = (scale.stand.facing * Math.PI) / 180;
    spawn(
      {
        name: 'weighed_meat',
        prefab,
        components: { Attachment: { node: scale.socket }, Transform: scale.hang },
      },
      findNamed(world, scale.entity),
    );
  }

  /** 正演着就接管人，返回 true。 */
  update(dt: number): boolean {
    this.holdDoor();
    if (!this.current) return false;
    this.clock += dt;
    if (this.current === 'enter') this.walkOut();
    else if (this.current === 'drag') this.holdStill();
    else if (this.clock >= this.level.scale.seconds) this.end();
    return true;
  }

  /** 不看了，直接到演完的样子。 */
  skip(): void {
    if (this.current !== 'enter') return;
    const { gate } = this.level;
    this.openDoor();
    this.animatorOf(gate.entity).time = gate.seconds;
    this.run.body.place(gate.walkTo);
    this.end();
  }

  /** 想先跑去躲雨的，翻滚就不看了。 */
  private holdStill(): void {
    const { controls } = this.run;
    if (controls.take('roll') || this.landedFor > LINGER || this.clock > LONGEST_DRAG) return this.end();
    controls.forget();
  }

  private walkOut(): void {
    const { run, level, clock } = this;
    const { gate } = level;
    const { controls, body, facing } = run;
    if (controls.take('roll')) return this.skip();
    controls.forget();
    Object.assign(controls.intent, { yaw: facing, pitch: 0 });
    if (clock < gate.walkAt) return;
    this.openDoor();
    controls.intent.forward = 1;
    if (planar(body.position, gate.walkTo) < ARRIVED || clock > gate.walkAt + GIVE_UP) this.end();
  }

  /** 动画后半段是把门关上，停在开着的那一刻。 */
  private holdDoor(): void {
    const { entity, seconds } = this.level.gate;
    const animator = this.run.world.get(findNamed(this.run.world, entity), Animator);
    if (animator && animator.time >= seconds) Object.assign(animator, { speed: 0, time: seconds });
  }

  private animatorOf(name: string): { time: number } {
    return this.run.world.require(findNamed(this.run.world, name), Animator);
  }

  private openDoor(): void {
    const { world, terrain } = this.run;
    const leaf = findNamed(world, this.level.gate.leaf);
    if (!world.get(leaf, Solid)) return;
    world.remove(leaf, Solid);
    terrain.forget(leaf);
  }

  private play(name: string, clip: string): void {
    const { world } = this.run;
    world.set(findNamed(world, name), Animator, { clip, speed: 1, loop: false, fade: 0, time: 0 });
  }

  private begin(name: Scene, view: CutsceneConfig, finish: () => void): void {
    this.current = name;
    this.view = view;
    this.clock = 0;
    this.finish = finish;
    this.run.controls.forget();
  }

  private end(): void {
    this.current = undefined;
    this.view = undefined;
    this.run.controls.forget();
    this.finish();
  }
}
