import type { Hold } from '../creature/holds.ts';
import { saturate, smoothstep } from '../math/scalar.ts';
import { UP, type Vec3, vec3 } from '../math/vector.ts';
import type { Contact } from './coil.ts';

/** 换一处抓要经过的几步和各自的秒数：吸盘一排排松开、整条垂下来、荡过去、贴上。合起来是设计稿的 1.1 秒一步。 */
const STAGES = { peel: 0.28, droop: 0.26, reach: 0.42, press: 0.2 } as const;
/** 离抓点多近算碰到，米；等不到就最多等几倍的时间。 */
const TOUCH = 0.4;
/** 荡过去最快多快，米/秒：隔得远就多花点时间，不会像甩鞭子一样扫过石头。 */
const SWING_SPEED = 9;
const PATIENCE = 2.5;
/** 松开不抓了，多久收回到动作给的姿势。 */
const LET_GO = 0.45;
/** 探出去时离开表面多高，占路程的比例。 */
const ARCH = 0.35;
/** 松开时先离开表面多远，米。 */
const PEEL_LIFT = 0.25;
/** 荡过去走的是往下兜的弧：离开表面 1 份，往下坠几份。 */
const SAG = 0.9;

type Stage = 'free' | 'held' | keyof typeof STAGES;

export interface HandGrip {
  readonly contact: Contact;
  /** 手在这个点上的把握，0 完全听动作的，1 正好在点上。 */
  readonly weight: number;
  /** 贴上去几成。 */
  readonly wrap: number;
}

/** 一条触腕抓东西的手：抓着哪一处，是不是正在换。 */
export class Hand {
  hold: Hold | undefined;
  private stage: Stage = 'free';
  private elapsed = 0;
  private weight = 0;
  private readonly from: Vec3 = [0, 0, 0];
  private leaving: Hold | undefined;
  /** 这一步要走多少秒。 */
  private duration = 1;

  /** 正挂着多少分量，0–1。 */
  get strength(): number {
    if (this.stage === 'held') return 1;
    if (this.stage === 'peel') return 1 - this.progress;
    return this.stage === 'press' ? this.progress : 0;
  }

  get settled(): boolean {
    return this.stage === 'held';
  }

  /** 整条腕这时有多软，0–1：松开以后垂下来，荡到半路才重新使劲。 */
  get slack(): number {
    if (this.stage === 'droop') return smoothstep(this.progress * 2.5);
    return this.stage === 'reach' && this.leaving ? 1 - smoothstep(this.progress * 1.8) : 0;
  }

  /** 正在换手，这时别的腕不能也松。 */
  get moving(): boolean {
    return this.stage !== 'held' && this.stage !== 'free';
  }

  /** 一出场就抓着。 */
  grab(hold: Hold): void {
    this.hold = hold;
    this.weight = 1;
    this.enter('held');
  }

  /** 松开去抓另一处；不给就松手垂下来。at 是贴着的那一节此刻在哪。 */
  move(next: Hold | undefined, at: Readonly<Vec3>): void {
    vec3.copy(at as Vec3, this.from);
    this.leaving = this.hold;
    this.hold = next;
    if (this.leaving) this.enter('peel');
    else this.enter(next ? 'reach' : 'free');
  }

  update(at: Readonly<Vec3>, dt: number): void {
    this.elapsed += dt;
    if (this.stage === 'free') this.weight = Math.max(0, this.weight - dt / LET_GO);
    if (this.stage === 'held' || this.stage === 'free' || this.progress < 1) return;
    // 腕有惯性，手可能还没跟到；真碰到了才算贴上。
    const gap = this.hold && vec3.distance(at as Vec3, this.hold.position as Vec3);
    if (this.stage === 'reach' && gap! > TOUCH && this.elapsed < this.duration * PATIENCE) return;
    if (this.stage === 'peel') this.enter(this.hold ? 'droop' : 'free');
    else if (this.stage === 'droop') {
      vec3.copy(at as Vec3, this.from);
      this.weight = 0;
      this.enter('reach');
    } else this.enter(this.stage === 'reach' ? 'press' : 'held');
  }

  /** 这一刻手该在哪、贴几成。thickness 是腕在接触处的半径。 */
  grip(thickness: number): HandGrip | undefined {
    const going = this.stage === 'reach' || this.stage === 'press' || this.stage === 'held';
    const hold = going ? this.hold : this.leaving;
    if (!hold) return undefined;
    const contact = contactOf(hold, thickness);
    const t = this.progress;
    switch (this.stage) {
      case 'held':
        return { contact, weight: 1, wrap: 1 };
      case 'press':
        return { contact, weight: 1, wrap: smoothstep(t) };
      case 'reach': {
        const point = vec3.lerp(this.from, contact.point as Vec3, smoothstep(t));
        const rise = 4 * ARCH * t * (1 - t) * vec3.distance(this.from, contact.point as Vec3);
        const bow = vec3.normalize(vec3.addScaled(hold.normal as Vec3, UP as Vec3, -SAG));
        vec3.addScaled(point, bow, rise, point);
        // 从动作给的姿势接过来：离手越远，越先跟着动作。
        this.weight = Math.max(this.weight, smoothstep(t * 2));
        return { contact: { ...contact, point }, weight: this.weight, wrap: 0 };
      }
      case 'droop': {
        const point = vec3.addScaled(contact.point as Vec3, hold.normal as Vec3, PEEL_LIFT);
        return { contact: { ...contact, point }, weight: 1 - smoothstep(t * 2), wrap: 0 };
      }
      case 'peel':
      case 'free': {
        const lift = PEEL_LIFT * (this.stage === 'peel' ? t ** 2 : 1);
        const point = vec3.addScaled(contact.point as Vec3, hold.normal as Vec3, lift);
        const wrap = this.stage === 'peel' ? 1 - smoothstep(t) : 0;
        return { contact: { ...contact, point }, weight: smoothstep(this.weight), wrap };
      }
    }
  }

  private get progress(): number {
    return this.stage === 'held' || this.stage === 'free' ? 1 : saturate(this.elapsed / this.duration);
  }

  private enter(stage: Stage): void {
    this.stage = stage;
    this.elapsed = 0;
    if (stage === 'peel') this.weight = 1;
    if (stage === 'held' || stage === 'free') return;
    const way = stage === 'reach' ? vec3.distance(this.from, this.hold!.position as Vec3) : 0;
    this.duration = Math.max(STAGES[stage], way / SWING_SPEED);
  }
}

function contactOf({ position, normal, along, radius }: Hold, thickness: number): Contact {
  return {
    point: vec3.addScaled(position as Vec3, normal as Vec3, thickness),
    tangent: along,
    inward: vec3.negate(normal as Vec3),
    radius: radius === undefined ? Infinity : radius + thickness,
  };
}

/** 离 ideal 最近、没被别的手占着的一处。 */
export function nearestHold(
  holds: readonly Hold[],
  kind: string,
  ideal: Readonly<Vec3>,
  taken: ReadonlySet<Hold>,
): Hold | undefined {
  let best: Hold | undefined;
  let least = Infinity;
  for (const hold of holds) {
    if (hold.kind !== kind || taken.has(hold)) continue;
    const distance = vec3.distance(hold.position as Vec3, ideal as Vec3);
    if (distance >= least) continue;
    best = hold;
    least = distance;
  }
  return best;
}
