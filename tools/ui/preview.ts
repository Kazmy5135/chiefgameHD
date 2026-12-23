/** 不开显卡看界面：静态图做底，假玩法填数据。网址里 `?show=` 选哪一屏，见 samples.ts。 */
import { playerSettings, type GameControls, type GameEvent, type GameMode, type GameState } from '#game';
import { GameScreens } from '../../src/app/ui/game/gameUi.ts';
import { TEXTS } from '../../src/app/ui/game/texts.ts';
import { PLAYING, SAMPLES } from './samples.ts';

const params = new URLSearchParams(location.search);
const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
canvas.style.backgroundImage = `url(${params.get('backdrop') ?? ''})`;

/** 只会换画面的假玩法，记下收到过哪些指令。 */
class FakeGame implements GameControls {
  readonly log: string[] = [];
  state: GameState = PLAYING;
  private events: readonly GameEvent[] = [];

  show(name: string): void {
    const sample = SAMPLES[name];
    if (!sample) throw new Error(`没有假数据 ${name}`);
    this.state = sample.state;
    this.events = sample.events ?? [];
  }
  takeEvents(): readonly GameEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }
  start = (): void => this.go('start', 'playing');
  pause = (): void => this.go('pause', 'paused');
  resume = (): void => this.go('resume', 'playing');
  restart = async (): Promise<void> => this.go('restart', 'playing');
  leave = async (): Promise<void> => this.go('leave', 'title');

  private go(command: string, mode: GameMode): void {
    this.log.push(command);
    this.state = { ...PLAYING, mode };
  }
}

const game = new FakeGame();
game.show(params.get('show') ?? 'title');
const ui = new GameScreens({
  host: document.body,
  canvas,
  controls: game,
  text: TEXTS,
  settings: playerSettings(),
  tour: () => void game.log.push('tour'),
});

/** 界面每帧花了多久，毫秒。 */
const costs: number[] = [];
let previous = performance.now();
const step = (now: number): void => {
  const started = performance.now();
  ui.refresh((now - previous) / 1000);
  costs.push(performance.now() - started);
  previous = now;
  requestAnimationFrame(step);
};
requestAnimationFrame(step);

Object.assign(window, { game, costs });
