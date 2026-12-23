import type { Engine, Plugin } from '#engine';
import { type GameControls, GameEventReader, playerSettings } from '#game';
import { Pilot, PlayPlugin, type PlaySession } from '../play/index.ts';
import { GameCamera } from './gameCamera.ts';
import { GameInput } from './gameInput.ts';
import type { AppOptions } from './options.ts';
import { reopen, type Session } from './session.ts';
import { createGameUi } from './ui/game/index.ts';
import { WeatherControl } from './weatherControl.ts';

/** 顿帧时时间还走这么快：全停会像卡了。 */
const HIT_STOP_PACE = 0.04;

/** 游戏：玩法装进引擎，再接上输入、镜头和界面。 */
export class GameHost {
  readonly plugin: PlayPlugin;
  /** 按顺序装：玩法先走，镜头跟在后面。 */
  readonly plugins: readonly Plugin[];
  private readonly options: AppOptions;
  private engine: Engine | undefined;
  private readonly camera: GameCamera;
  private stopLeft = 0;

  constructor(level: string, options: AppOptions) {
    this.options = options;
    this.plugin = new PlayPlugin(level);
    this.camera = new GameCamera(this.plugin);
    this.plugins = [this.plugin, this.camera.plugin];
  }

  get scene(): string {
    return this.plugin.session.level.scene;
  }

  /** 场景载入以后调。 */
  open(engine: Engine, canvas: HTMLCanvasElement): Session {
    this.engine = engine;
    const { session } = this.plugin;
    const weather = new WeatherControl(engine);
    const input = this.options.isPiloted
      ? undefined
      : new GameInput(canvas, session.controls, () => playerSettings().sensitivity);
    session.feel = {
      jolt: (hitStop, kick) => {
        this.stopLeft = Math.max(this.stopLeft, hitStop);
        this.camera.kick(kick);
      },
    };
    if (this.options.isPiloted) session.pilot = new Pilot(session);
    window.playSession = session;
    this.showTitle(weather);
    let pending: { readonly isStarting: boolean; done(): void } | undefined;
    const reload = async (isStarting: boolean): Promise<void> => {
      // 画质要重开页面才换得了，等到重来的时候一起换
      if (playerSettings().quality !== this.options.quality) return reopen({ quality: undefined });
      await engine.loadScene(this.scene);
      this.showTitle(weather);
      if (isStarting) this.start(weather);
    };
    // 按钮随时会点，等手上这一帧画完、下一帧开头再清场景
    const queue = (isStarting: boolean): Promise<void> =>
      new Promise((done) => (pending ??= { isStarting, done }));
    const ui = createGameUi(document.body, this.controlsFor(session, weather, queue));
    return {
      shortcuts: {},
      prepare: async () => {
        if (!pending) return;
        const { isStarting, done } = pending;
        await reload(isStarting);
        pending = undefined;
        done();
      },
      update: (elapsed) => {
        this.camera.elapsed = elapsed;
        input?.update();
        weather.update();
      },
      pace: (elapsed) => this.pace(elapsed),
      refresh: () => ui.refresh(this.camera.elapsed),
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
    this.camera.stop();
  }

  private start(weather: WeatherControl): void {
    const engine = this.engine!;
    const { session } = this.plugin;
    if (session.mode !== 'title') return;
    if (weather.isPaused) weather.toggle();
    session.start(engine.weather, engine.clock.time);
    this.camera.start(engine);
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
}

declare global {
  interface Window {
    /** 给试玩脚本读的。 */
    playSession?: PlaySession;
  }
}
