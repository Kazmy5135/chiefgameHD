import type { Random } from '#engine';
import type { Cue } from '../config.ts';
import type { SoundBank } from './bank.ts';
import { amplitude, SILENT } from './decibels.ts';
import type { Desk } from './desk.ts';

type Point = ArrayLike<number>;

export interface PlayOptions {
  /** 在哪响；不写就在正中，不分远近。 */
  readonly position?: Point;
  /** 晚几秒响。 */
  readonly after?: number;
  /** 再加减几分贝。 */
  readonly gain?: number;
}

interface Voice {
  readonly name: string;
  readonly priority: number;
  readonly source: AudioBufferSourceNode;
  readonly level: GainNode;
  readonly panner: PannerNode | undefined;
  readonly begins: number;
}

/** 正在响的一声：跟着东西走，或者提前收掉。 */
export interface Playing {
  move(position: Point): void;
  /** 几秒内收掉。 */
  stop(fade?: number): void;
  /** 还没开始响的就不响了，已经在响的让它响完。 */
  cancel(): void;
  readonly isOver: boolean;
}

/** 同时最多响几个。 */
const MAX_VOICES = 36;
/** 掐掉一声时用几秒收掉，太短会咔嗒。 */
const CUT_FADE = 0.03;
/** 让位的时间比声音本身短一点。 */
const DUCK_SECONDS = 0.35;
/** 每远一截，高频被雾和水汽吃掉的截止频率降到 1/e，米。 */
const HAZE = 38;
const HAZE_STARTS = 8;
const SEMITONE = 2 ** (1 / 12);
/** 两只耳朵认前后左右的那一套最费，左右音量差就够了。 */
const PANNING: PanningModelType = 'equalpower';

/** 一声一声的都从这里放。管随机变化、距离、同时几个、不够时掐谁。 */
export class Voices {
  private readonly desk: Desk;
  private readonly bank: SoundBank;
  private readonly cues: ReadonlyMap<string, Cue>;
  private readonly random: Random;
  private readonly playing = new Set<Voice>();
  private readonly lastBegan = new Map<string, number>();
  private readonly ear = [0, 0, 0];

  constructor(desk: Desk, bank: SoundBank, cues: ReadonlyMap<string, Cue>, random: Random) {
    this.desk = desk;
    this.bank = bank;
    this.cues = cues;
    this.random = random;
  }

  get count(): number {
    return this.playing.size;
  }

  /** 耳朵在哪、朝哪。 */
  listen(position: Point, forward: Point): void {
    const { listener } = this.desk.context;
    for (let axis = 0; axis < 3; axis++) this.ear[axis] = position[axis];
    [listener.positionX.value, listener.positionY.value, listener.positionZ.value] = this.ear;
    listener.forwardX.value = forward[0];
    listener.forwardY.value = forward[1];
    listener.forwardZ.value = forward[2];
  }

  distanceTo(position: Point): number {
    const [x, y, z] = this.ear;
    return Math.hypot(position[0] - x, position[1] - y, position[2] - z);
  }

  /** 放一声。太远听不见、同类太多、挤不进来的时候没有返回值。 */
  play(name: string, { position, after = 0, gain = 0 }: PlayOptions = {}): Playing | undefined {
    const cue = this.cues.get(name);
    if (!cue) throw new Error(`没有声音 ${name}，看 content/audio/cues.json`);
    const { context } = this.desk;
    const when = context.currentTime + after;
    const distance = position ? this.distanceTo(position) : 0;
    const loudness = cue.gain + gain - 20 * Math.log10(Math.max(distance / cue.reach, 1));
    if (loudness <= SILENT || !this.makeRoom(name, cue, when)) return undefined;

    const clip = this.bank.pick(this.choose(cue.sounds ?? [name]));
    const bend = cue.transpose + this.random.range(-cue.pitch, cue.pitch);
    const source = this.desk.source(clip, when, SEMITONE ** bend);
    const level = new GainNode(context, { gain: amplitude(cue.gain + gain + this.random.range(-1.2, 0.6)) });
    const panner = position && this.place(position, cue.reach);
    this.wire(source, level, panner, distance, cue);
    const voice: Voice = { name, priority: cue.priority, source, level, panner, begins: when };
    this.playing.add(voice);
    source.onended = () => this.release(voice);
    this.lastBegan.set(name, when);
    if (cue.duck > 0) this.desk.duck(cue.duck + Math.min(loudness - cue.gain, 0), after + DUCK_SECONDS);
    return this.handle(voice);
  }

  stopAll(): void {
    for (const voice of [...this.playing]) this.cut(voice, CUT_FADE);
  }

  private handle(voice: Voice): Playing {
    const { playing, desk } = this;
    return {
      move: (to) => {
        if (voice.panner) moveTo(voice.panner, to);
      },
      stop: (fade = CUT_FADE) => this.cut(voice, fade),
      cancel: () => {
        if (voice.begins > desk.context.currentTime) this.cut(voice, CUT_FADE);
      },
      get isOver() {
        return !playing.has(voice);
      },
    };
  }

  private choose(sounds: readonly string[]): string {
    return sounds[Math.floor(this.random.next() * sounds.length)];
  }

  /** 同名的不许太挤；声道满了，掐掉最不要紧、响得最久的那个。 */
  private makeRoom(name: string, { limit, gap, priority }: Cue, when: number): boolean {
    if (Math.abs(when - (this.lastBegan.get(name) ?? -Infinity)) < gap) return false;
    const same = [...this.playing].filter((voice) => voice.name === name);
    if (same.length >= limit) this.cut(same[0], CUT_FADE);
    if (this.playing.size < MAX_VOICES) return true;
    let weakest: Voice | undefined;
    for (const voice of this.playing) if (!weakest || voice.priority < weakest.priority) weakest = voice;
    if (!weakest || weakest.priority > priority) return false;
    this.cut(weakest, CUT_FADE);
    return true;
  }

  private place(position: Point, reach: number): PannerNode {
    return new PannerNode(this.desk.context, {
      panningModel: PANNING,
      distanceModel: 'inverse',
      refDistance: reach,
      rolloffFactor: 1,
      positionX: position[0],
      positionY: position[1],
      positionZ: position[2],
    });
  }

  private wire(
    source: AudioNode,
    level: GainNode,
    panner: PannerNode | undefined,
    distance: number,
    { bus }: Cue,
  ): void {
    let end: AudioNode = source;
    if (distance > HAZE_STARTS) {
      const frequency = 16000 * Math.exp(-(distance - HAZE_STARTS) / HAZE);
      end = end.connect(new BiquadFilterNode(this.desk.context, { type: 'lowpass', frequency, Q: 0.5 }));
    }
    end = end.connect(level);
    if (panner) end = end.connect(panner);
    end.connect(this.desk.input(bus));
  }

  private cut(voice: Voice, fade: number): void {
    if (!this.playing.delete(voice)) return;
    const { currentTime } = this.desk.context;
    if (voice.begins > currentTime) {
      voice.source.stop();
      return;
    }
    voice.level.gain.setTargetAtTime(0, currentTime, fade / 4);
    voice.source.stop(currentTime + fade * 1.5);
  }

  private release(voice: Voice): void {
    this.playing.delete(voice);
    voice.level.disconnect();
    voice.panner?.disconnect();
  }
}

function moveTo(panner: PannerNode, position: Point): void {
  panner.positionX.value = position[0];
  panner.positionY.value = position[1];
  panner.positionZ.value = position[2];
}
