import type { Position, Prompt, WorkState } from '#game';
import { isInZone } from '../config/level.ts';
import { distance, planar, yawTo } from '../math.ts';
import type { Run } from '../run.ts';
import { type Foe, nearest } from '../scene/creatures.ts';
import { chestOf } from '../combat/aim.ts';
import type { BossFight } from './bossFight.ts';
import type { Cargo } from './cargo.ts';

/** 站多近够得着地上的肉、尸体，米。 */
const REACH = 1.7;
/** 割肉每隔这么久响一刀，秒。 */
const CUT_EVERY = 0.55;

/** 现在能做的一件事。 */
interface Offer {
  readonly verb: Prompt['verb'];
  readonly position: Position;
  /** 按住几秒做完；按一下就行的没有。 */
  readonly seconds?: number;
  /** 同一件事的记号，换了就从头来。 */
  readonly key: unknown;
  /** 手上在干什么活；只是按住、不动手的没有。 */
  readonly work?: WorkState['kind'];
  finish(): void;
}

/** 按 E 能做的事：割、扛、放、绕钢缆、交货。每步挑一件最要紧的。 */
export class Interactions {
  prompt: Prompt | undefined;
  work: WorkState | undefined;
  private readonly run: Run;
  private readonly cargo: Cargo;
  private readonly boss: BossFight;
  private readonly settle: () => void;
  /** 每只死了的怪割走了几样。 */
  private readonly carved = new Map<Foe, number>();
  private key: unknown;
  private held = 0;
  private lifting: (() => void) | undefined;

  constructor(run: Run, cargo: Cargo, boss: BossFight, settle: () => void) {
    this.run = run;
    this.cargo = cargo;
    this.boss = boss;
    this.settle = settle;
  }

  /** isFree：人能腾出手来。 */
  update(isFree: boolean, dt: number): void {
    this.followActions();
    this.prompt = this.work = undefined;
    const offer = this.offers().find((one) => one !== undefined);
    if (!offer || !isFree) {
      this.key = undefined;
      return;
    }
    const { verb, position, seconds } = offer;
    if (offer.key !== this.key) [this.key, this.held] = [offer.key, 0];
    if (seconds === undefined) {
      if (this.run.controls.take('use')) offer.finish();
    } else this.hold(offer, seconds, dt);
    this.prompt = { verb, position, progress: seconds === undefined ? undefined : this.held / seconds };
  }

  canCarve(): boolean {
    return this.carvable() !== undefined;
  }

  private hold(offer: Offer, seconds: number, dt: number): void {
    const { controls, emit, body } = this.run;
    if (!controls.intent.isUseHeld) {
      this.held = Math.max(0, this.held - dt * 2);
      return;
    }
    controls.take('use');
    if (offer.verb === 'wind') this.boss.tighten();
    const before = this.held;
    this.held = Math.min(seconds, this.held + dt);
    if (offer.work) {
      this.run.facing = yawTo(body.position, offer.position);
      this.work = { kind: offer.work, progress: this.held / seconds, grip: offer.position };
    }
    const isDone = this.held >= seconds;
    if (
      offer.verb === 'carve' &&
      (isDone || Math.floor(before / CUT_EVERY) !== Math.floor(this.held / CUT_EVERY))
    )
      emit({ type: 'cut', position: offer.position, isDone });
    if (!isDone) return;
    this.held = 0;
    this.key = undefined;
    offer.finish();
  }

  /** 扛、放的动作做到那一刻，东西才真的上肩、落地。 */
  private followActions(): void {
    const { action } = this.run;
    if (action.is('carry_lift') && action.passed(action.timing?.grab)) this.lifting?.();
    if (action.is('carry_drop') && action.passed(action.timing?.release)) this.cargo.putDown();
    if (!action.is('carry_lift')) this.lifting = undefined;
  }

  private offers(): (Offer | undefined)[] {
    return [this.offerSettle(), this.offerWind(), this.offerLift(), this.offerCarve(), this.offerDrop()];
  }

  private offerSettle(): Offer | undefined {
    const { level, body } = this.run;
    const { carried, packed } = this.cargo;
    const [x, , z] = body.position;
    const { inside, wants, leaveSeconds } = level.settle;
    if ((!carried && packed.length === 0) || !isInZone(level.zones[inside], x, z)) return undefined;
    const offer = { position: [...body.position] as Position, finish: this.settle };
    if (carried?.kind === wants) return { ...offer, verb: 'settle', key: 'settle' };
    return { ...offer, verb: 'leave', key: 'leave', seconds: leaveSeconds };
  }

  private offerWind(): Offer | undefined {
    const { level, body } = this.run;
    const { anchorReach, secondsPerTurn } = level.boss;
    if (!this.boss.canWind()) return undefined;
    const anchor = this.boss.anchors.find(({ position }) => planar(position, body.position) < anchorReach);
    if (!anchor) return undefined;
    const finish = (): void => this.boss.wind(anchor);
    const { position } = anchor;
    return { verb: 'wind', position, seconds: secondsPerTurn, key: anchor, work: 'wind', finish };
  }

  private offerLift(): Offer | undefined {
    const item = this.cargo.nearestDropped(this.run.body.position, REACH);
    if (!item || this.cargo.carried) return undefined;
    const finish = (): void => {
      this.run.facing = yawTo(this.run.body.position, item.position);
      this.start('carry_lift');
      this.lifting = () => this.cargo.lift(item);
    };
    return { verb: 'lift', position: item.position, key: item, finish };
  }

  private offerCarve(): Offer | undefined {
    const found = this.cargo.carried ? undefined : this.carvable();
    if (!found) return undefined;
    const { foe, position } = found;
    const taken = this.carved.get(foe) ?? 0;
    const { good, seconds } = foe.config.carve[taken];
    const finish = (): void => {
      this.carved.set(foe, taken + 1);
      this.cargo.gain(good, this.run.body.position);
    };
    return { verb: 'carve', position, seconds, key: `${foe.entity}/${taken}`, work: 'carve', finish };
  }

  private offerDrop(): Offer | undefined {
    if (!this.cargo.carried) return undefined;
    const finish = (): void => this.start('carry_drop');
    return { verb: 'drop', position: [...this.run.body.position], key: 'drop', finish };
  }

  private start(name: 'carry_lift' | 'carry_drop'): void {
    this.run.action.start(name);
    this.run.emit({ type: 'action', name, position: [...this.run.body.position] });
  }

  private carvable(): { foe: Foe; position: Position } | undefined {
    const { foes, body } = this.run;
    const chest = chestOf(this.run);
    for (const foe of foes.within(body.position, REACH)) {
      if (!foe.isDead || (this.carved.get(foe) ?? 0) >= foe.config.carve.length) continue;
      const sphere = nearest(foe.spheres(), chest);
      if (sphere && distance(sphere.position, chest) - sphere.radius < REACH)
        return { foe, position: [...sphere.position] };
    }
    return undefined;
  }
}
