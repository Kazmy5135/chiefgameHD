import { BUSES, type BusName } from '../config.ts';
import type { Clip } from './bank.ts';
import { amplitude } from './decibels.ts';

export type VolumeName = 'master' | 'music' | 'effects';
export type Volumes = Readonly<Record<VolumeName, number>>;

/** 音量条到音量：听起来均匀，拉到底是静音。 */
const SLIDER_POWER = 2;
/** 总音量最后再压几分贝，给雨和大招同时响留余地。 */
const HEADROOM = -1;
/** 停着的时候整场压低多少，再闷一点。 */
const PAUSED = { gain: -16, cutoff: 700 };
const OPEN_CUTOFF = 20000;
/** 调节跟上的快慢，秒。 */
const GLIDE = { volume: 0.05, pause: 0.15, space: 0.18, duck: 0.03, release: 0.45 };

/** 换到某种头顶下：外面的声音剩多亮、多响，和两种混响各多少。 */
export interface Space {
  readonly cutoff: number;
  readonly gain: number;
  readonly reverb: number;
  readonly drum: number;
}

/**
 * 调音台。
 *
 *   outdoors ─ 闷 ─┐
 *   indoors ───────┴─ 让位 ─┐
 *   effects ─┬──────────────┼─ 音效 ─┬─ 停着压低 ─┐
 *            └─ 两种混响 ───┘        │            ├─ 总音量 ─ 限幅 ─ 喇叭
 *   music ─────────── 音乐 ──────────┘            │
 *   interface ────────────────────────────────────┘
 */
export class Desk {
  readonly context: BaseAudioContext;
  private readonly inputs: Record<BusName, GainNode>;
  private readonly muffle: BiquadFilterNode;
  private readonly outside: GainNode;
  private readonly yielding: GainNode;
  private readonly sends: Record<'reverb' | 'drum', GainNode>;
  private readonly sliders: Record<VolumeName, GainNode>;
  private readonly pauseGain: GainNode;
  private readonly pauseFilter: BiquadFilterNode;
  private duckedUntil = 0;
  private isPaused = false;
  private duckDepth = 0;

  constructor(context: BaseAudioContext, rooms: Record<'reverb' | 'drum', AudioBuffer>) {
    this.context = context;
    const gain = (): GainNode => context.createGain();
    const lowpass = (): BiquadFilterNode =>
      new BiquadFilterNode(context, { type: 'lowpass', frequency: OPEN_CUTOFF, Q: 0.5 });
    this.inputs = Object.fromEntries(BUSES.map((name) => [name, gain()])) as Record<BusName, GainNode>;
    this.sliders = { master: gain(), music: gain(), effects: gain() };
    [this.muffle, this.outside, this.yielding] = [lowpass(), gain(), gain()];
    [this.pauseGain, this.pauseFilter] = [gain(), lowpass()];
    this.sends = { reverb: gain(), drum: gain() };

    const { inputs, sliders } = this;
    inputs.outdoors.connect(this.muffle).connect(this.outside).connect(this.yielding);
    inputs.indoors.connect(this.yielding).connect(sliders.effects);
    inputs.effects.connect(sliders.effects);
    for (const name of ['reverb', 'drum'] as const) {
      const room = new ConvolverNode(context, { buffer: rooms[name] });
      this.sends[name].gain.value = 0;
      inputs.effects.connect(this.sends[name]).connect(room).connect(sliders.effects);
    }
    sliders.effects.connect(this.pauseFilter);
    inputs.music.connect(sliders.music).connect(this.pauseFilter);
    this.pauseFilter.connect(this.pauseGain).connect(sliders.master);
    inputs.interface.connect(sliders.master);
    const limiter = new DynamicsCompressorNode(context, {
      threshold: -7,
      knee: 4,
      ratio: 16,
      attack: 0.002,
      release: 0.16,
    });
    const trim = new GainNode(context, { gain: amplitude(HEADROOM) });
    sliders.master.connect(limiter).connect(trim).connect(context.destination);
  }

  input(bus: BusName): AudioNode {
    return this.inputs[bus];
  }

  setVolumes(volumes: Volumes): void {
    for (const [name, value] of Object.entries(volumes))
      this.glide(this.sliders[name as VolumeName].gain, value ** SLIDER_POWER, GLIDE.volume);
  }

  /** 每帧都能调，变了才动。 */
  setPaused(isPaused: boolean): void {
    if (isPaused === this.isPaused) return;
    this.isPaused = isPaused;
    this.glide(this.pauseGain.gain, isPaused ? amplitude(PAUSED.gain) : 1, GLIDE.pause);
    this.glide(this.pauseFilter.frequency, isPaused ? PAUSED.cutoff : OPEN_CUTOFF, GLIDE.pause);
  }

  enter({ cutoff, gain, reverb, drum }: Space): void {
    this.glide(this.muffle.frequency, cutoff, GLIDE.space);
    this.glide(this.outside.gain, amplitude(gain), GLIDE.space);
    this.glide(this.sends.reverb.gain, amplitude(reverb), GLIDE.space);
    this.glide(this.sends.drum.gain, amplitude(drum), GLIDE.space);
  }

  /** 要紧的一声：环境声让开几分贝，过了 seconds 秒再慢慢回来。 */
  duck(decibels: number, seconds: number): void {
    const { currentTime } = this.context;
    if (decibels <= 0 || (currentTime < this.duckedUntil && decibels < this.duckDepth)) return;
    this.duckDepth = decibels;
    this.duckedUntil = currentTime + seconds;
    const { gain } = this.yielding;
    gain.cancelScheduledValues(currentTime);
    gain.setTargetAtTime(amplitude(-decibels), currentTime, GLIDE.duck);
    gain.setTargetAtTime(1, this.duckedUntil, GLIDE.release);
  }

  /** 开始放一段，循环的只绕中间那段，两头多录的不放。 */
  source({ buffer, start, duration, isLoop }: Clip, when: number, rate = 1): AudioBufferSourceNode {
    const node = new AudioBufferSourceNode(this.context, { buffer, playbackRate: rate });
    if (!isLoop) {
      node.start(when, start, duration);
      return node;
    }
    Object.assign(node, { loop: true, loopStart: start, loopEnd: start + duration });
    node.start(when, start);
    return node;
  }

  glide(param: AudioParam, value: number, seconds: number): void {
    param.setTargetAtTime(value, this.context.currentTime, seconds);
  }
}
