import type { Hold } from '../creature/holds.ts';
import { saturate, smoothstep } from '../math/scalar.ts';
import { type Vec3, vec3 } from '../math/vector.ts';
import type { Contact } from './coil.ts';

/** 换一处抓要经过的几步和各自的秒数：吸盘一排排松开、探出去、贴上。合起来是设计稿的 1.1 秒一步。 */
const STAGES = { peel: 0.35, reach: 0.5, press: 0.25 } as const;
/** 离抓点多近算碰到，米；等不到就最多等几倍的时间。 */
const TOUCH = 0.4;
const PATIENCE = 2.5;
/** 松开不抓了，多久收回到动作给的姿势。 */
const LET_GO = 0.45;
/** 探出去时离开表面多高，占路程的比例。 */
const ARCH = 0.35;
/** 松开时先离开表面多远，米。 */
const PEEL_LIFT = 0.25;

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

  /** 正挂着多少分量，0–1。 */
  get strength(): number {
    if (this.stage === 'held') return 1;
    if (this.stage === 'peel') return 1 - this.progress;
    return this.stage === 'press' ? this.progress : 0;
  }

  get settled(): boolean {
    return this.stage === 'held';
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
    if (this.stage === 'reach' && gap! > TOUCH && this.elapsed < STAGES.reach * PATIENCE) return;
    if (this.stage === 'peel') {
      vec3.copy(at as Vec3, this.from);
      this.enter(this.hold ? 'reach' : 'free');
    } else this.enter(this.stage === 'reach' ? 'press' : 'held');
  }

  /** 这一刻手该在哪、贴几成。thickness 是腕在接触处的半径。 */
  grip(thickness: number): HandGrip | undefined {
    const hold = this.stage === 'peel' || this.stage === 'free' ? this.leaving : this.hold;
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
        vec3.addScaled(point, hold.normal as Vec3, rise, point);
        // 从动作给的姿势接过来：离手越远，越先跟着动作。
        this.weight = Math.max(this.weight, smoothstep(t * 2));
        return { contact: { ...contact, point }, weight: this.weight, wrap: 0 };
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
    return this.stage === 'held' || this.stage === 'free' ? 1 : saturate(this.elapsed / STAGES[this.stage]);
  }

  private enter(stage: Stage): void {
    this.stage = stage;
    this.elapsed = 0;
    if (stage === 'peel') this.weight = 1;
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
