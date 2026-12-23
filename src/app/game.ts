import { type Engine, Interpolated, Transform, type Plugin, type System, type SystemContext } from '#engine';
import { type GameControls, GameEventReader } from '#game';
import { type HunterCamera, PlayPlugin, type PlaySession, ShoulderCamera } from '../play/index.ts';
import { adaptExposure, exposureOffsetAt } from '../plugins/world/index.ts';
import { GameInput } from './gameInput.ts';
import type { Session } from './session.ts';
import { createGameUi } from './ui/game/index.ts';
import { WeatherControl } from './weatherControl.ts';

/** 顿帧时时间还走这么快：全停会像卡了。 */
const HIT_STOP_PACE = 0.04;

/** 游戏：玩法装进引擎，再接上输入、镜头和界面。 */
export class GameHost {
  readonly plugin: PlayPlugin;
  /** 按顺序装：玩法先走，镜头跟在后面。 */
  readonly plugins: readonly Plugin[];
  private engine: Engine | undefined;
  private camera: HunterCamera | undefined;
  private stopLeft = 0;
  private realElapsed = 0;

  constructor(level: string) {
    this.plugin = new PlayPlugin(level);
    // 登记在 late 阶段：固定步走完、画之前，镜头才跟得上这一帧的人
    const camera: System = { name: 'play.camera', phase: 'late', update: (step) => this.followHunter(step) };
    this.plugins = [this.plugin, { name: 'play.camera', setup: ({ systems }) => systems.add(camera) }];
  }

  get scene(): string {
    return this.plugin.session.level.scene;
  }

  /** 场景载入以后调。 */
  open(engine: Engine, canvas: HTMLCanvasElement): Session {
    this.engine = engine;
    const { session } = this.plugin;
    const weather = new WeatherControl(engine);
    const input = new GameInput(canvas, session.controls, () => 1);
    session.feel = {
      jolt: (hitStop, kick) => {
        this.stopLeft = Math.max(this.stopLeft, hitStop);
        this.camera?.kick(kick);
      },
    };
    this.showTitle(weather);
    let pending: Promise<void> | undefined;
    const reload = async (isStarting: boolean): Promise<void> => {
      await engine.loadScene(this.scene);
      this.showTitle(weather);
      if (isStarting) this.start(weather);
    };
    const queue = (isStarting: boolean): Promise<void> => (pending ??= reload(isStarting));
    const ui = createGameUi(document.body, this.controlsFor(session, weather, queue));
    return {
      shortcuts: {},
      prepare: async () => {
        if (!pending) return;
        await pending;
        pending = undefined;
      },
      update: (elapsed) => {
        this.realElapsed = elapsed;
        input.update();
        weather.update();
      },
      pace: (elapsed) => this.pace(elapsed),
      refresh: () => ui.refresh(this.realElapsed),
    };
  }

  private controlsFor(
    session: PlaySession,
    weather: WeatherControl,
    reload: (isStarting: boolean) => Promise<void>,
  ): GameControls {
    const reader = new GameEventReader();
    return {
      state: session.state,
      takeEvents: () => reader.read(this.engine!.world),
      start: () => this.start(weather),
      pause: () => session.pause(),
      resume: () => session.resume(),
      restart: () => reload(true),
      leave: () => reload(false),
    };
  }

  private showTitle(weather: WeatherControl): void {
    const engine = this.engine!;
    const { session } = this.plugin;
    const { shot, weather: phase } = session.level.title;
    session.begin(engine.world, engine.weather, engine.levels, engine.clock.time);
    engine.selectShot(shot);
    weather.seek(phase);
    if (!weather.isPaused) weather.toggle();
    this.camera = undefined;
  }

  private start(weather: WeatherControl): void {
    const engine = this.engine!;
    const { session } = this.plugin;
    if (session.mode !== 'title') return;
    if (weather.isPaused) weather.toggle();
    session.start(engine.weather, engine.clock.time);
    this.camera = new ShoulderCamera(session.terrain);
    engine.renderer.resetHistory();
  }

  /** 这一帧世界走几秒：停着不走，打中的一顿走得极慢。 */
  private pace(elapsed: number): number {
    const { session } = this.plugin;
    if (session.mode === 'paused') return 0;
    const stopped = Math.min(this.stopLeft, elapsed);
    this.stopLeft -= stopped;
    const paced = elapsed - stopped * (1 - HIT_STOP_PACE);
    session.timeScale = elapsed > 0 ? paced / elapsed : 1;
    return paced;
  }

  private followHunter({ world, alpha }: SystemContext): void {
    const { engine, camera } = this;
    if (!engine || !camera) return;
    const { session } = this.plugin;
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
      this.realElapsed,
    );
    const wanted = exposureOffsetAt(world, view.position);
    const exposureOffset = adaptExposure(engine.camera.exposureOffset, wanted, this.realElapsed);
    engine.camera = { ...view, exposureOffset };
    session.camera.position = view.position;
    session.camera.forward = [
      view.target[0] - view.position[0],
      view.target[1] - view.position[1],
      view.target[2] - view.position[2],
    ];
  }
}
