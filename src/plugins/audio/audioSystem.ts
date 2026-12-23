import { type ContentLibrary, Random, type System, type SystemContext } from '#engine';
import { GameEventReader, gameState, playerSettings } from '#game';
import { AudioScene } from './audioScene.ts';
import { Backlog } from './backlog.ts';
import { type AudioConfig, loadAudioConfig } from './config.ts';
import { loadTapes } from './mix/bank.ts';

const SAMPLE_RATE = 48000;
/** 声音的随机另起一个，不和怪物抢随机数，画面才和没声音时一样。 */
const SEED = 20061;
/** 页面切走再回来，一次最多补这么久。 */
const MAX_ELAPSED = 0.25;
const GESTURES = ['pointerdown', 'keydown'] as const;

/**
 * 真正出声的那一层：有人在玩才开。先载素材，等人点一下页面再出声——浏览器不许没点就响。
 * 在固定步之后跑，打中当帧就响。
 */
export class AudioSystem implements System {
  readonly name = 'audio';
  readonly phase = 'late';
  private readonly content: ContentLibrary;
  private readonly events = new GameEventReader();
  private readonly backlog = new Backlog();
  private context: AudioContext | undefined;
  private scene: AudioScene | undefined;
  private previous = 0;
  private isPlaying = false;

  constructor(content: ContentLibrary) {
    this.content = content;
  }

  update({ world, weather, levels, time }: SystemContext): void {
    const game = gameState(world);
    const fresh = this.events.read(world);
    if (!game) {
      if (this.isPlaying) this.scene?.stop();
      this.isPlaying = false;
      return;
    }
    this.context ??= this.open();
    if (!this.scene || this.context.state !== 'running') {
      this.backlog.add(fresh);
      return;
    }
    const events = [...this.backlog.take(), ...fresh];
    this.isPlaying = true;
    const now = this.context.currentTime;
    const elapsed = Math.min(now - this.previous, MAX_ELAPSED);
    this.previous = now;
    const { period } = weather;
    const phase = weather.phase(time);
    this.scene.update({ world, game, events, water: levels.water, phase, period, elapsed });
  }

  private open(): AudioContext {
    const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
    const wake = (): void => {
      void context.resume();
    };
    for (const gesture of GESTURES) window.addEventListener(gesture, wake, { capture: true });
    // 切到别的窗口时画面停着，声音也停
    document.addEventListener('visibilitychange', () => (document.hidden ? void context.suspend() : wake()));
    const config = loadAudioConfig(this.content);
    this.load(context, config).catch((error: unknown) => {
      // 没有声音也能玩，不为它把整局停下
      console.error('声音没有载入', error);
    });
    return context;
  }

  private async load(context: AudioContext, config: AudioConfig): Promise<void> {
    const tapes = await loadTapes(context, config.bank, `${import.meta.env.BASE_URL}assets/`);
    const scene = new AudioScene(context, config, tapes, new Random(SEED));
    playerSettings().subscribe(({ volume, music, effects }) =>
      scene.setVolumes({ master: volume, music, effects }),
    );
    this.scene = scene;
  }
}
