import type { Random } from '#engine';
import type { BusName, Cue } from '../config.ts';
import type { SoundBank } from './bank.ts';
import { amplitude } from './decibels.ts';
import type { Desk } from './desk.ts';
import { moveTo, type Strip, Strips } from './strips.ts';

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
  readonly strip: Strip;
  readonly bus: BusName;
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
/** 传到耳边比这还轻就不放：底噪盖得住，省下建节点的时间。分贝。 */
const BURIED = -34;
/** 挪动不到这么远不重摆，米。 */
const NUDGE = 0.08;
/** 让位的时间比声音本身短一点。 */
const DUCK_SECONDS = 0.35;
const SEMITONE = 2 ** (1 / 12);

/** 一声一声的都从这里放。管随机变化、距离、同时几个、不够时掐谁。 */
export class Voices {
  private readonly desk: Desk;
  private readonly bank: SoundBank;
  private readonly cues: ReadonlyMap<string, Cue>;
  private readonly random: Random;
  private readonly strips: Strips;
  private readonly playing = new Set<Voice>();
  private readonly lastBegan = new Map<string, number>();
  private readonly ear = [0, 0, 0];

  constructor(desk: Desk, bank: SoundBank, cues: ReadonlyMap<string, Cue>, random: Random) {
    this.desk = desk;
    this.bank = bank;
    this.cues = cues;
    this.random = random;
    this.strips = new Strips(desk);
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

  /** 在那里放一声听得见，也不用掐掉别的。一直响的声音靠它决定要不要起。 */
  fits(name: string, position: Point): boolean {
    const cue = this.cueOf(name);
    if (loudnessAt(cue, this.distanceTo(position)) <= BURIED || this.playing.size >= MAX_VOICES) return false;
    let same = 0;
    for (const voice of this.playing) if (voice.name === name) same++;
    return same < cue.limit;
  }

  /** 放一声。太远听不见、同类太多、挤不进来的时候没有返回值。 */
  play(name: string, { position, after = 0, gain = 0 }: PlayOptions = {}): Playing | undefined {
    const cue = this.cueOf(name);
    const { context } = this.desk;
    const when = context.currentTime + after;
    const distance = position ? this.distanceTo(position) : 0;
    const loudness = loudnessAt(cue, distance) + gain;
    if (loudness <= BURIED || !this.makeRoom(name, cue, when)) return undefined;

    const clip = this.bank.pick(this.choose(cue.sounds ?? [name]));
    const bend = cue.transpose + this.random.range(-cue.pitch, cue.pitch);
    const source = this.desk.source(clip, when, SEMITONE ** bend);
    const level = amplitude(cue.gain + gain + this.random.range(-1.2, 0.6));
    const strip = this.strips.take({ cue, gain: level, position, distance });
    source.connect(strip.entry);
    const voice: Voice = { name, priority: cue.priority, source, strip, bus: cue.bus, begins: when };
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
    let at: Point | undefined;
    return {
      move: (to) => {
        const { panner } = voice.strip;
        // 响完的通道可能已经给了别的声音，不能再挪
        if (!panner || !playing.has(voice)) return;
        if (at && Math.hypot(to[0] - at[0], to[1] - at[1], to[2] - at[2]) < NUDGE) return;
        at = [to[0], to[1], to[2]];
        moveTo(panner, at);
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

  private cueOf(name: string): Cue {
    const cue = this.cues.get(name);
    if (!cue) throw new Error(`没有声音 ${name}，看 content/audio/cues.json`);
    return cue;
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

  private cut(voice: Voice, fade: number): void {
    if (!this.playing.delete(voice)) return;
    const { currentTime } = this.desk.context;
    if (voice.begins > currentTime) {
      voice.source.stop();
      return;
    }
    voice.strip.level.gain.setTargetAtTime(0, currentTime, fade / 4);
    voice.source.stop(currentTime + fade * 1.5);
  }

  /** 真的响完了，通道才收回去。 */
  private release(voice: Voice): void {
    this.playing.delete(voice);
    voice.source.disconnect();
    this.strips.giveBack(voice.strip, voice.bus);
  }
}

/** 传到耳边还剩几分贝。 */
function loudnessAt({ gain, reach }: Cue, distance: number): number {
  return gain - 20 * Math.log10(Math.max(distance / reach, 1));
}
