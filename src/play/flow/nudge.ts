import type { Position } from '#game';
import type { LevelConfig } from '../config/level.ts';
import { planar, type ReadonlyVec3 } from '../math.ts';

/** 看人是不是卡住了要看的几样。 */
export interface Situation {
  /** 现在该干什么；换了就是有进展。 */
  readonly objective: string;
  /** 正事做到哪了，哪怕没换目标，变了也算有进展。 */
  readonly progress: string;
  readonly position: ReadonlyVec3;
  readonly waypoint: Position | undefined;
  /** 除了等没别的可做，比如在屋檐下等雨停。 */
  readonly isWaiting: boolean;
}

/** 一件事做了很久没进展，就该再提醒一次。往该去的地方走近了也算进展。 */
export class Nudge {
  private readonly config: LevelConfig['nudge'];
  private known = '';
  private nearest = Infinity;
  private idleFor = 0;

  constructor(config: LevelConfig['nudge']) {
    this.config = config;
  }

  /** 每步调一次，该提醒的那一步返回 true。 */
  update({ objective, progress, position, waypoint, isWaiting }: Situation, dt: number): boolean {
    const now = `${objective} ${progress}`;
    const gap = waypoint ? planar(position, waypoint) : Infinity;
    if (now !== this.known) [this.known, this.nearest, this.idleFor] = [now, gap, 0];
    if (gap < this.nearest - this.config.closer) [this.nearest, this.idleFor] = [gap, 0];
    if (isWaiting) return false;
    this.idleFor += dt;
    if (this.idleFor < this.config.seconds) return false;
    this.idleFor = 0;
    return true;
  }
}
