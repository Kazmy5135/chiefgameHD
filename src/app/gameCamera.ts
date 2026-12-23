import {
  type Engine,
  Interpolated,
  type Plugin,
  type System,
  type SystemContext,
  Transform,
  type World,
} from '#engine';
import { type HunterCamera, type PlayPlugin, ShoulderCamera } from '../play/index.ts';
import { adaptExposure, exposureOffsetAt } from '../plugins/world/index.ts';

/** 挡住人的东西透出多大一块：以离地这么高为中心，这么宽，米。 */
const CHEST = 1.15;
const CLEARING = 0.75;

/** 玩的时候镜头跟着人；标题画面用场景自己的机位，不管。 */
export class GameCamera {
  /** 装在玩法后面。登记在 late 阶段：固定步走完、画之前，才跟得上这一帧的人。 */
  readonly plugin: Plugin;
  /** 这一帧真的过了几秒；顿帧时镜头照常动。 */
  elapsed = 0;
  private readonly play: PlayPlugin;
  private engine: Engine | undefined;
  private camera: HunterCamera | undefined;
  /** 上一帧还是过场的固定镜头。 */
  private wasFixed = false;

  constructor(play: PlayPlugin) {
    this.play = play;
    const system: System = { name: 'play.camera', phase: 'late', update: (step) => this.follow(step) };
    this.plugin = { name: 'play.camera', setup: ({ systems }) => systems.add(system) };
  }

  /** 从标题的机位切到人身后。 */
  start(engine: Engine): void {
    this.engine = engine;
    this.camera = new ShoulderCamera(this.play.session.terrain, this.play.session.foes);
    engine.renderer.resetHistory();
  }

  stop(): void {
    this.camera = undefined;
  }

  kick(strength: number): void {
    this.camera?.kick(strength);
  }

  private exposure({ camera }: Engine, world: World, position: readonly [number, number, number]): number {
    return adaptExposure(camera.exposureOffset, exposureOffsetAt(world, position), this.elapsed);
  }

  /** 过场演完切回人身后，不从旧画面里拖影。 */
  private cutBack({ renderer }: Engine, camera: HunterCamera): void {
    this.wasFixed = false;
    camera.cut();
    renderer.resetHistory();
  }

  private follow({ world, alpha }: SystemContext): void {
    const { engine, camera } = this;
    if (!engine || !camera) return;
    const { session } = this.play;
    if (session.view) {
      engine.camera = {
        ...session.view,
        exposureOffset: this.exposure(engine, world, session.view.position),
      };
      this.wasFixed = true;
      return;
    }
    if (this.wasFixed) this.cutBack(engine, camera);
    const { hunter } = session.state;
    const to = world.require(hunter.entity, Transform).position;
    const from = world.get(hunter.entity, Interpolated)?.position ?? to;
    const at = (axis: number): number => from[axis] + (to[axis] - from[axis]) * alpha;
    const { yaw, pitch } = session.controls.intent;
    const view = camera.update(
      {
        feet: [at(0), at(1), at(2)],
        yaw,
        pitch,
        isRunning: hunter.locomotion.gait === 'run',
        isLaden: hunter.carrying !== undefined,
      },
      this.elapsed,
    );
    const { position, target } = view;
    const focus = { position: [at(0), at(1) + CHEST, at(2)] as const, radius: CLEARING };
    engine.camera = { ...view, focus, exposureOffset: this.exposure(engine, world, position) };
    session.camera.position = position;
    session.camera.forward = [target[0] - position[0], target[1] - position[1], target[2] - position[2]];
  }
}
