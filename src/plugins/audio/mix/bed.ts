import type { BusName } from '../config.ts';
import type { SoundBank } from './bank.ts';
import { amplitude, SILENT } from './decibels.ts';
import type { Desk } from './desk.ts';

/** 音量跟上目标的快慢，秒；听不见以后多久停掉。 */
const GLIDE = 0.12;
const LINGER = 3;

/** 一直垫着的一层：要响的时候开始绕，听不见一会儿就停，省得白算。 */
export class Bed {
  private readonly desk: Desk;
  private readonly bank: SoundBank;
  private readonly sound: string;
  private readonly bus: BusName;
  private playing: { source: AudioBufferSourceNode; level: GainNode } | undefined;
  private silentSince = 0;
  private target = -1;

  constructor(desk: Desk, bank: SoundBank, sound: string, bus: BusName) {
    this.desk = desk;
    this.bank = bank;
    this.sound = sound;
    this.bus = bus;
  }

  get isPlaying(): boolean {
    return this.playing !== undefined;
  }

  /** 每帧调一次。glide 是多少秒跟上。 */
  set(decibels: number, glide = GLIDE): void {
    const { currentTime } = this.desk.context;
    const target = amplitude(decibels);
    if (decibels > SILENT) {
      this.silentSince = currentTime;
      this.playing ??= this.start(currentTime);
    }
    if (!this.playing) return;
    if (Math.abs(target - this.target) > this.target * 0.01) {
      this.desk.glide(this.playing.level.gain, target, glide);
      this.target = target;
    }
    if (currentTime - this.silentSince > Math.max(LINGER, glide * 6)) this.stop();
  }

  /** 几层要对齐着走时，由外面定同一个开始时刻。 */
  start(when: number): NonNullable<Bed['playing']> {
    const source = this.desk.source(this.bank.pick(this.sound), when);
    const level = new GainNode(this.desk.context, { gain: 0 });
    source.connect(level).connect(this.desk.input(this.bus));
    this.playing = { source, level };
    this.target = 0;
    return this.playing;
  }

  stop(): void {
    if (!this.playing) return;
    const { source, level } = this.playing;
    source.stop();
    source.onended = () => level.disconnect();
    this.playing = undefined;
    this.target = -1;
  }
}
