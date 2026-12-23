import type { Random } from '#engine';
import type { RoofKind, Soundscape } from '../config.ts';
import type { SoundBank } from '../mix/bank.ts';
import { Bed } from '../mix/bed.ts';
import { sampleTrack, SILENT } from '../mix/decibels.ts';
import type { Desk } from '../mix/desk.ts';
import type { Playing, Voices } from '../mix/voices.ts';
import { passed, roofOver, wallDelay } from './roof.ts';

type Point = readonly [number, number, number];

export interface Place {
  /** 人的脚底。 */
  readonly feet: Point;
  readonly isSheltered: boolean;
  /** 水面多高，泥泡从那里冒。 */
  readonly water: number;
  /** 一轮天气的第几秒，和一轮多长。 */
  readonly phase: number;
  readonly period: number;
}

/** 雨和晴天的底：几层一直垫着的，零星冒出来的，到点响一次的，待在一处一直响的。 */
export class WeatherSounds {
  private readonly desk: Desk;
  private readonly voices: Voices;
  private readonly random: Random;
  private readonly scape: Soundscape;
  private readonly beds: readonly Bed[];
  private readonly fixtures = new Map<Point, Playing>();
  private readonly waits: number[];
  private before: number | undefined;
  private roof: RoofKind | undefined;

  constructor(desk: Desk, bank: SoundBank, voices: Voices, scape: Soundscape, random: Random) {
    this.desk = desk;
    this.voices = voices;
    this.random = random;
    this.scape = scape;
    this.beds = scape.layers.map(({ sound, bus }) => new Bed(desk, bank, sound, bus));
    this.waits = scape.sprinkles.map(() => random.next());
  }

  update(place: Place, elapsed: number): void {
    const { scape } = this;
    const roof = roofOver(scape, place.feet, place.isSheltered);
    if (roof !== this.roof) this.desk.enter(scape.spaces[roof]);
    this.roof = roof;
    const delay = wallDelay(scape, place.feet[2]);
    scape.layers.forEach(({ level, under, follows }, i) => {
      const isHere = under === undefined || under.includes(roof);
      const phase = follows ? lateBy(place.phase, delay, scape.wall) : place.phase;
      this.beds[i].set(isHere ? sampleTrack(level, phase) : SILENT);
    });
    this.sprinkle(place, elapsed);
    this.strikeMoments(place, delay);
    this.tendFixtures();
    this.before = place.phase;
  }

  stop(): void {
    for (const bed of this.beds) bed.stop();
    for (const [, playing] of this.fixtures) playing.stop();
    this.fixtures.clear();
    this.before = undefined;
  }

  private sprinkle({ feet, water, phase }: Place, elapsed: number): void {
    this.scape.sprinkles.forEach(({ cue, rate, around, at }, i) => {
      this.waits[i] -= sampleTrack(rate, phase) * elapsed;
      if (this.waits[i] > 0) return;
      // 间隔忽长忽短，平均正好是 rate
      this.waits[i] = -Math.log(1 - this.random.next());
      const position = at ? this.oneOf(at) : around && this.near(feet, water, around);
      this.voices.play(cue, { position });
    });
  }

  private strikeMoments({ phase, period }: Place, delay: number): void {
    const { before } = this;
    if (before === undefined) return;
    const { moments, wall } = this.scape;
    for (const { cue, time, every, until = time, beforeWall, at } of moments) {
      const first = beforeWall === undefined ? time : wall.start + delay - beforeWall;
      for (let when = first; when <= Math.max(until, first); when += every ?? Infinity)
        if (passed(before, phase, when, period)) this.voices.play(cue, { position: at });
    }
  }

  /** 走近了开始响，走远了停。 */
  private tendFixtures(): void {
    for (const { cue, at, far } of this.scape.fixtures) {
      for (const position of at) {
        const isNear = this.voices.distanceTo(position) < far;
        const playing = this.fixtures.get(position);
        // 声道不够时会被掐掉，空出来再接着响
        if (isNear && (!playing || playing.isOver)) {
          const started = this.voices.play(cue, { position });
          if (started) this.fixtures.set(position, started);
        } else if (!isNear && playing) {
          playing.stop(1);
          this.fixtures.delete(position);
        }
      }
    }
  }

  private oneOf(points: readonly Point[]): Point {
    return points[Math.floor(this.random.next() * points.length)];
  }

  private near([x, , z]: Point, water: number, [low, high]: readonly [number, number]): Point {
    const angle = this.random.range(0, 2 * Math.PI);
    const distance = this.random.range(low, high);
    return [x + Math.cos(angle) * distance, water, z + Math.sin(angle) * distance];
  }
}

/** 雨墙没到之前，跟着墙来的那几层停在墙前的样子；到了再接着走，下匀以后追平。 */
function lateBy(phase: number, delay: number, { start, seconds }: Soundscape['wall']): number {
  const since = phase - start;
  if (since < 0 || since > seconds * 2) return phase;
  return since < delay ? start : start + (since - delay) * ((seconds * 2) / (seconds * 2 - delay));
}
