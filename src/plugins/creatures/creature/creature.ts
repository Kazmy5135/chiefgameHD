import type { Random } from '#engine';
import type { StateConfig } from '../behavior/behaviorSchema.ts';
import { Brain, type Driver } from '../behavior/brain.ts';
import { Showcase, type ShowcaseOptions } from '../behavior/showcase.ts';
import type { Actor, Peer } from '../behavior/situation.ts';
import { hitCenter, type Strike, Strikes } from '../combat/strikes.ts';
import { type HitOutcome, type IncomingHit, Vitals } from '../combat/vitals.ts';
import { SpringBank } from '../dynamics/springBank.ts';
import { unrotate, vec3, type Vec3 } from '../math/vector.ts';
import { BodySway, SWAY_CHANNELS } from '../modules/bodySway.ts';
import { Drag } from '../modules/drag.ts';
import { Gaze } from '../modules/gaze.ts';
import type { Footfall } from '../modules/gait.ts';
import { Legs } from '../modules/legs.ts';
import { LifeSigns } from '../modules/life.ts';
import { Meters } from '../modules/meters.ts';
import { Recoil } from '../modules/recoil.ts';
import { SpringChain } from '../modules/springChain.ts';
import { MotionPlayer } from '../motion/motionPlayer.ts';
import { Pose } from '../rig/pose.ts';
import type { CreatureDefinition } from './definition.ts';
import { type AuthoredMove, Mover } from './mover.ts';
import type { SlotBoard } from './slots.ts';
import { isSheltered, RAIN_THRESHOLD, type Surroundings, type Target } from './surroundings.ts';

/** 这一步里发生的、别人可能关心的事。 */
export interface StepReport {
  readonly footfalls: readonly Footfall[];
  readonly strikes: readonly Strike[];
  readonly signals: readonly string[];
}

/** 眼睛看人的哪个高度，占身高的比例。 */
const EYE_LEVEL = 0.85;

/** 一只怪：行为 → 动作 → 叠加 → 弹簧 → 骨骼 → 腿和链条，每个固定步走一遍。 */
export class Creature implements Actor {
  readonly id: number;
  readonly definition: CreatureDefinition;
  readonly mover: Mover;
  readonly player: MotionPlayer;
  readonly vitals: Vitals;
  readonly meters: Meters;
  readonly radius: number;
  readonly pose: Pose;
  /** 上一步的姿态，画面在两步之间插值。 */
  readonly previousPose: Pose;
  /** 本步开着的特效和强度。 */
  readonly emitters = new Map<string, number>();
  /** 腿够不着落点的最大误差，米；调参时应接近 0。 */
  legError = 0;
  readonly legs: Legs | undefined;
  private readonly springs: SpringBank;
  /** 转速类自由度累计转了多少度。 */
  private readonly turned: Float64Array;
  private readonly life: LifeSigns;
  private readonly recoil: Recoil;
  private readonly drag: Drag;
  private readonly gaze: Gaze;
  private readonly sway: BodySway | undefined;
  private readonly swayChannels: readonly number[];
  private readonly chains: readonly { readonly chain: SpringChain; readonly reach: number | undefined }[];
  private readonly strikes = new Strikes();
  private readonly channel: Readonly<
    Record<'forward' | 'side' | 'steer' | 'track' | 'tempo' | 'life', number>
  >;
  private readonly grips: readonly number[];
  private driver: Driver;
  private state: StateConfig | undefined;
  private pending = new Set<string>();
  private pendingDamage = 0;
  /** 正抓着谁、抓在哪根骨头上。 */
  private grabbed: { readonly target: string; readonly bone: number } | undefined;
  private settled = false;

  constructor(id: number, definition: CreatureDefinition, random: Random, showcase?: ShowcaseOptions) {
    const { config, rig, motions, behavior } = definition;
    this.id = id;
    this.definition = definition;
    this.radius = config.radius;
    this.mover = new Mover(config.move);
    this.player = new MotionPlayer(rig, motions, random.fork());
    this.vitals = new Vitals(config.vitals, rig);
    this.pose = new Pose(rig.skeleton);
    this.previousPose = new Pose(rig.skeleton);
    this.springs = new SpringBank(rig.tunings, rig.min, rig.max);
    this.turned = new Float64Array(rig.channels.size);
    this.life = new LifeSigns(config.life, rig.channels, random.fork());
    this.recoil = new Recoil(config.recoil, rig.channels);
    this.drag = new Drag(config.drag, rig.channels);
    this.gaze = new Gaze(rig, random.fork());
    this.legs = config.gait && new Legs(rig, config.gait, random.fork());
    this.sway = config.sway && new BodySway(config.sway);
    this.swayChannels = this.sway ? SWAY_CHANNELS.map((name) => rig.channels.indexOf(name)) : [];
    this.chains = [...rig.chains.values()].map((chain) => ({
      chain: new SpringChain(rig.skeleton, chain),
      reach: chain.reach === undefined ? undefined : rig.channels.indexOf(chain.reach),
    }));
    this.channel = {
      forward: rig.channels.indexOf('root.forward'),
      side: rig.channels.indexOf('root.side'),
      steer: rig.channels.indexOf('root.steer'),
      track: rig.channels.indexOf('root.track'),
      tempo: rig.channels.indexOf('tempo'),
      life: rig.channels.indexOf('life'),
    };
    this.grips = [...rig.legs.keys()].map((leg) => rig.channels.indexOf(`${leg}.grip`));
    this.driver = showcase
      ? new Showcase(behavior, this, showcase)
      : new Brain(behavior, this, random.fork());
    this.meters = new Meters(config.meters, rig.channels, random.fork());
  }

  /** 各通道此刻的值。 */
  get values(): Float64Array {
    return this.springs.value;
  }

  get stateName(): string {
    return this.driver.current;
  }

  get tags(): readonly string[] {
    return this.state?.tags ?? [];
  }

  step(world: Surroundings, slots: SlotBoard, peers: Iterable<Peer>, dt: number): StepReport {
    this.previousPose.copyFrom(this.pose);
    this.sufferRain(world, dt);
    const senses = { world, slots, peers, signals: this.pending, damage: this.pendingDamage };
    this.pending = new Set();
    this.pendingDamage = 0;
    const { playCount } = this.player;
    const { intent, focus, state } = this.driver.update(senses, dt);
    this.state = state;
    const signals = this.player.update(dt * this.values[this.channel.tempo]);
    for (const signal of signals) this.pending.add(signal);
    if (this.player.playCount !== playCount) this.strikes.reset();

    this.mover.update(intent, this.authoredMove(), world.ground, dt);
    this.animate(focus, dt);
    const footfalls = this.moveBody(world, focus, dt);
    this.updateEmitters();
    this.vitals.recover(dt);
    const strikes = this.strikes.update(this.player.activeHits(this.values), this.pose, world.targets, dt);
    this.updateGrab(strikes, signals);
    return { footfalls, strikes, signals };
  }

  /** 挨一下。身体当场晃，状态反应由行为按信号决定。 */
  receive(hit: IncomingHit): HitOutcome {
    const outcome = this.vitals.receive(hit, this.pose, this.values);
    const force = vec3.scale(vec3.normalize(hit.direction as Vec3), hit.impact);
    this.recoil.hit(unrotate(force, this.pose.originRotation), outcome.part);
    this.pendingDamage += outcome.damage;
    this.pending.add('hit').add(`hit:${hit.kind}`).add(`hit:${hit.kind}:${outcome.part}`);
    if (outcome.broken) this.pending.add('broken').add(`broken:${outcome.part}`);
    if (outcome.killed) this.pending.add('dead');
    return outcome;
  }

  /** 被抓着的人此刻该在哪。 */
  get held(): { target: string; position: Readonly<Vec3> } | undefined {
    return (
      this.grabbed && { target: this.grabbed.target, position: this.pose.worldPosition[this.grabbed.bone] }
    );
  }

  /** 当前要给人看的危险范围，世界坐标。 */
  warnings(): { from: Vec3; to: Vec3; radius: number }[] {
    const bone = this.pose.skeleton.names[0];
    return this.player.activeWarnings(this.values).map(({ offset, end, radius }) => ({
      from: hitCenter({ bone, offset }, this.pose),
      to: hitCenter({ bone, offset: end ?? offset }, this.pose),
      radius,
    }));
  }

  hits(): { position: Vec3; radius: number }[] {
    return this.player
      .activeHits(this.values)
      .map((window) => ({ position: hitCenter(window, this.pose), radius: window.radius }));
  }

  private updateGrab(strikes: readonly Strike[], signals: readonly string[]): void {
    for (const { target, kind, hold } of strikes) {
      this.pending.add('landed').add(`landed:${kind}`);
      if (hold !== undefined) this.grabbed = { target, bone: this.pose.skeleton.indexOf(hold) };
    }
    const lost = strikes.length === 0 && !this.tags.includes('holding');
    if (signals.includes('release') || lost) this.grabbed = undefined;
  }

  private sufferRain(world: Surroundings, dt: number): void {
    const scald = this.state?.scald ?? 0;
    if (scald === 0 || world.rain < RAIN_THRESHOLD || isSheltered(world.shelters, this.mover.position))
      return;
    if (this.vitals.drain(scald * world.rain * dt)) this.pending.add('dead');
  }

  private authoredMove(): AuthoredMove {
    const { channel, values } = this;
    const tempo = values[channel.tempo];
    return {
      forward: values[channel.forward] * tempo,
      side: values[channel.side] * tempo,
      steer: values[channel.steer],
      track: values[channel.track],
    };
  }

  /** 动作目标加上各种叠加，再过弹簧。 */
  private animate(focus: Target | undefined, dt: number): void {
    const { target } = this.player;
    const goal = Float64Array.from(target);
    this.meters.add(goal);
    this.life.add(goal, target[this.channel.life], dt);
    this.recoil.add(goal, dt);
    this.drag.add(goal, this.values, dt);
    const eyes = focus && vec3.add(focus.position as Vec3, [0, focus.height * EYE_LEVEL, 0]);
    this.gaze.add(goal, this.pose, eyes, dt);
    this.swayChannels.forEach((channel, i) => {
      goal[channel] += this.sway!.offsets[i];
    });
    // 只有站在地上才抓得住地；跳着、挂着时脚归动作管。
    if (this.mover.mode !== 'walk') for (const grip of this.grips) goal[grip] = 0;
    if (this.settled) this.springs.update(goal, dt);
    else {
      this.springs.reset(goal);
      this.drag.reset(goal);
    }
  }

  private moveBody(world: Surroundings, focus: Target | undefined, dt: number): Footfall[] {
    const { pose, mover, values, legs } = this;
    if (!this.settled) legs?.reset(mover, values, world.ground);
    const footfalls = legs?.step(pose, values, mover, world.ground, dt) ?? [];
    vec3.copy(mover.position, pose.originPosition);
    pose.originRotation.splice(0, 4, ...mover.rotation);
    this.definition.rig.spin(values, this.turned, dt);
    this.definition.rig.apply(values, this.turned, pose);
    pose.updateWorld();
    this.legError = legs?.solve(pose, values, world.ground, dt) ?? 0;
    this.moveChains(focus, dt);
    this.sway?.update(mover, legs?.gait.feet ?? [], footfalls, dt);
    if (!this.settled) this.previousPose.copyFrom(pose);
    this.settled = true;
    return footfalls;
  }

  private moveChains(focus: Target | undefined, dt: number): void {
    if (this.chains.length === 0) return;
    for (const { chain, reach } of this.chains) {
      if (!this.settled) chain.reset(this.pose);
      const pull =
        focus && reach !== undefined ? { target: focus.position, weight: this.values[reach] } : undefined;
      chain.update(this.pose, pull, dt);
    }
    this.pose.updateWorld();
  }

  private updateEmitters(): void {
    this.emitters.clear();
    const active = [
      ...Object.entries(this.state?.emit ?? {}),
      ...this.meters.emissions(),
      ...this.player.activeEmitters(this.values).map(({ emitter, strength }) => [emitter, strength] as const),
    ];
    for (const [name, strength] of active) {
      this.emitters.set(name, Math.max(strength, this.emitters.get(name) ?? 0));
    }
  }
}
