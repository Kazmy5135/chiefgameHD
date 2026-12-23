import type { Random } from '#engine';
import type { BehaviorConfig, StateConfig } from '../behavior/behaviorSchema.ts';
import { Ambush, type AmbushOptions } from '../behavior/ambush.ts';
import { Brain, type Driver } from '../behavior/brain.ts';
import { Showcase, type ShowcaseOptions } from '../behavior/showcase.ts';
import type { Actor, Peer } from '../behavior/situation.ts';
import { type HitPlace, hitCenter, type Strike, Strikes } from '../combat/strikes.ts';
import { type HitOutcome, type IncomingHit, Vitals } from '../combat/vitals.ts';
import { SpringBank } from '../dynamics/springBank.ts';
import { saturate } from '../math/scalar.ts';
import { unrotate, vec3, type Vec3 } from '../math/vector.ts';
import { BodySway, SWAY_CHANNELS } from '../modules/bodySway.ts';
import { Bumpers } from '../modules/bumpers.ts';
import { Drag } from '../modules/drag.ts';
import { Gaze } from '../modules/gaze.ts';
import type { Footfall } from '../modules/gait.ts';
import { Legs } from '../modules/legs.ts';
import { LifeSigns } from '../modules/life.ts';
import { Meters } from '../modules/meters.ts';
import { Recoil } from '../modules/recoil.ts';
import { MotionPlayer } from '../motion/motionPlayer.ts';
import { Pose } from '../rig/pose.ts';
import { boneNames } from '../modules/tentacleSchema.ts';
import { Appendages } from './appendages.ts';
import { confine } from './confine.ts';
import type { CreatureDefinition } from './definition.ts';
import { FLAT_GROUND } from './ground.ts';
import { type AuthoredMove, type MoveIntent, Mover } from './mover.ts';
import { sidestep } from './obstacles.ts';
import type { SlotBoard } from './slots.ts';
import { isNear, isSheltered, RAIN_THRESHOLD, type Surroundings, type Target } from './surroundings.ts';

/** 这一步里发生的、别人可能关心的事。 */
export interface StepReport {
  readonly footfalls: readonly Footfall[];
  readonly strikes: readonly Strike[];
  readonly signals: readonly string[];
}

/** 眼睛看人的哪个高度，占身高的比例。 */
const EYE_LEVEL = 0.85;
/** 占地半径以外这么远的柱子和墙，脚都可能踩到，米。 */
const LEG_ROOM = 2;
/** 没写 girth 的，身子占活动半径的几成：腿能跨、能收，只有身子会被挡住。 */
const BODY_SHARE = 0.7;
/** 离开雨以后每秒干掉几秒的量。 */
const DRYING = 2;
/** 动作发这个开头的信号就断掉那条肢体，演示断腕用。 */
const SEVER = 'sever:';
/** 动作发这个信号时两头互换。 */
const REVERSE = 'reverse';

/** 谁来控制它：都不写就是平常的行为。 */
export interface DriverOptions {
  readonly showcase?: ShowcaseOptions;
  readonly ambush?: AmbushOptions;
  /** 还没被惊动时摆的站姿，换掉出场状态自己的那个。 */
  readonly posture?: string;
}

/** 一只怪：行为 → 动作 → 叠加 → 弹簧 → 骨骼 → 腿和链条，每个固定步走一遍。 */
export class Creature implements Actor {
  readonly id: number;
  readonly definition: CreatureDefinition;
  readonly mover: Mover;
  readonly player: MotionPlayer;
  readonly vitals: Vitals;
  readonly meters: Meters;
  readonly radius: number;
  readonly girth: number;
  readonly ledge: number | undefined;
  readonly pose: Pose;
  /** 上一步的姿态，画面在两步之间插值。 */
  readonly previousPose: Pose;
  /** 本步开着的特效和强度。 */
  readonly emitters = new Map<string, number>();
  /** 腿够不着落点的最大误差，米；调参时应接近 0。 */
  legError = 0;
  readonly legs: Legs | undefined;
  readonly appendages: Appendages;
  /** 雨里连着淋了多少秒；躲开雨就慢慢干。 */
  soaked = 0;
  private readonly springs: SpringBank;
  /** 转速类自由度累计转了多少度。 */
  private readonly turned: Float64Array;
  private readonly life: LifeSigns;
  private readonly recoil: Recoil;
  private readonly drag: Drag;
  private readonly gaze: Gaze;
  private readonly sway: BodySway | undefined;
  private readonly bumpers: Bumpers | undefined;
  private readonly swayChannels: readonly number[];
  private readonly strikes = new Strikes();
  private readonly channel: Readonly<
    Record<'forward' | 'side' | 'steer' | 'track' | 'tempo' | 'life', number>
  >;
  private readonly grips: readonly number[];
  /** 强度跟着通道走的特效。 */
  private readonly steady: readonly (readonly [emitter: string, channel: number])[];
  private driver: Driver;
  private state: StateConfig | undefined;
  private pending = new Set<string>();
  private pendingDamage = 0;
  /** 正抓着谁、抓在哪根骨头上。 */
  private grabbed: { readonly target: string; readonly bone: number } | undefined;
  private settled = false;
  private ground = FLAT_GROUND;

  constructor(
    id: number,
    definition: CreatureDefinition,
    random: Random,
    { showcase, ambush, posture }: DriverOptions = {},
  ) {
    const { config, rig, motions } = definition;
    const behavior = posture ? posedAs(definition.behavior, posture) : definition.behavior;
    this.id = id;
    this.definition = definition;
    this.radius = config.radius;
    this.girth = config.girth ?? config.radius * BODY_SHARE;
    this.ledge = config.ledge;
    this.mover = new Mover(config.move, hangingDrop(definition));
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
    this.appendages = new Appendages(definition, random);
    const gait = config.gait && { ...config.gait, ledge: config.ledge };
    this.legs = gait && new Legs(rig, gait, random.fork(), this.appendages.spine?.carriers);
    this.bumpers = config.bumpers && new Bumpers(config.bumpers, rig.skeleton);
    this.sway = config.sway && new BodySway(config.sway);
    this.swayChannels = this.sway ? SWAY_CHANNELS.map((name) => rig.channels.indexOf(name)) : [];
    this.channel = {
      forward: rig.channels.indexOf('root.forward'),
      side: rig.channels.indexOf('root.side'),
      steer: rig.channels.indexOf('root.steer'),
      track: rig.channels.indexOf('root.track'),
      tempo: rig.channels.indexOf('tempo'),
      life: rig.channels.indexOf('life'),
    };
    this.grips = [...rig.legs.keys()].map((leg) => rig.channels.indexOf(`${leg}.grip`));
    this.steady = Object.entries(config.emitters).flatMap(([name, { channel }]) =>
      channel === undefined ? [] : [[name, rig.channels.indexOf(channel)] as const],
    );
    if (showcase) this.driver = new Showcase(behavior, this, showcase, random.fork());
    else {
      const brain = new Brain(behavior, this, random.fork());
      this.driver = ambush ? new Ambush(behavior, brain, this, ambush) : brain;
    }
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

  step(world: Surroundings, slots: SlotBoard, peers: readonly Peer[], dt: number): StepReport {
    this.previousPose.copyFrom(this.pose);
    this.ground = world.ground;
    this.sufferRain(world, dt);
    const senses = { world, slots, peers, signals: this.pending, damage: this.pendingDamage };
    this.pending = new Set();
    this.pendingDamage = 0;
    const { playCount } = this.player;
    const { intent, focus, state } = this.driver.update(senses, dt);
    this.state = state;
    const signals = this.player.update(dt * this.values[this.channel.tempo]);
    for (const signal of signals) {
      this.pending.add(signal);
      if (signal === REVERSE) this.reverse();
      if (signal.startsWith(SEVER)) this.sever(this.appendages.rename(signal.slice(SEVER.length)));
    }
    if (this.player.playCount !== playCount) this.strikes.reset();

    this.travel(intent, world, focus, dt);
    this.animate(focus, dt);
    const footfalls = this.moveBody(world, focus, dt);
    this.updateEmitters();
    this.vitals.recover(dt);
    const strikes = this.strikes.update(
      this.player.activeHits(this.values),
      this.locate,
      this.pose,
      world.targets,
      dt,
    );
    this.updateGrab(strikes, signals);
    return { footfalls, strikes, signals };
  }

  /** 挨一下。身体当场晃，状态反应由行为按信号决定。 */
  receive(hit: IncomingHit): HitOutcome {
    const outcome = this.vitals.receive(hit, this.pose, this.values);
    const force = vec3.scale(vec3.normalize(hit.direction as Vec3), hit.impact);
    this.appendages.suspension?.push(force);
    this.recoil.hit(unrotate(force, this.pose.originRotation), outcome.part);
    this.pendingDamage += outcome.damage;
    this.pending.add('hit').add(`hit:${hit.kind}`).add(`hit:${hit.kind}:${outcome.part}`);
    if (outcome.broken) this.pending.add('broken').add(`broken:${outcome.part}`);
    if (outcome.killed) this.pending.add('dead');
    if (outcome.limb) this.pending.add(outcome.limb).add(`${outcome.limb}:${outcome.limbName}`);
    if (outcome.limb === 'severed') this.sever(outcome.limbName!);
    return outcome;
  }

  /** 外面发生的、行为要知道的事：被钩住往外拽、总汽阀关了。 */
  notify(event: string): void {
    this.pending.add(event);
  }

  /** 长条身体掉头：尾巴尖成了头，身体留在原地。 */
  reverse(): void {
    const lead = this.settled && this.mover.mode === 'walk' ? this.appendages.spine?.reverse() : undefined;
    if (!lead) return;
    this.mover.place(this.ground.project(lead.position).position, lead.yaw);
    this.player.permute(this.appendages.swapped);
    this.legs?.gait.reverse();
  }

  /** 刚从墙里、管子里钻出来，身子还有一截在里面。 */
  get emerging(): boolean {
    return this.appendages.emerging;
  }

  /** 被抓着的人此刻该在哪。 */
  get held(): { target: string; position: Readonly<Vec3> } | undefined {
    if (!this.grabbed) return undefined;
    const { target, bone } = this.grabbed;
    return { target, position: this.appendages.graspCenter(bone) ?? this.pose.worldPosition[bone] };
  }

  /** 当前要给人看的危险范围，世界坐标。 */
  warnings(): { from: Vec3; to: Vec3; radius: number }[] {
    const root = this.pose.skeleton.names[0];
    return this.player
      .activeWarnings(this.values)
      .map(({ bone = root, tentacle, drop, offset, end, radius }) => {
        if (tentacle !== undefined) {
          const { goal } = this.appendages.tentacles.get(this.appendages.rename(tentacle))!;
          const point = this.ground.project(goal).position;
          return { from: point, to: point, radius };
        }
        const from = this.locate({ bone, offset, drop });
        return { from, to: this.locate({ bone, offset: end ?? offset, drop }), radius };
      });
  }

  hits(): { position: Vec3; radius: number }[] {
    return this.player
      .activeHits(this.values)
      .map((window) => ({ position: this.locate(window), radius: window.radius }));
  }

  /** 命中球此刻在哪：换了头的管子要换到带路的那头，往下倒的落到地上。 */
  private readonly locate = (place: HitPlace): Vec3 => {
    const bone = this.appendages.rename(place.bone);
    // 另一头是绕竖轴转半圈的同一套骨头，位置也要跟着转。
    const [x, y, z] = place.offset;
    const center = hitCenter({ bone, offset: bone === place.bone ? place.offset : [-x, y, -z] }, this.pose);
    return place.drop ? this.ground.project(center).position : center;
  };

  private sever(limb: string): void {
    this.vitals.limbs.sever(limb);
    if (this.vitals.limbs.has(limb)) this.appendages.sever(limb, this.vitals.limbs.cutOf(limb));
  }

  private updateGrab(strikes: readonly Strike[], signals: readonly string[]): void {
    for (const { target, kind, hold } of strikes) {
      this.pending.add('landed').add(`landed:${kind}`);
      if (hold !== undefined) {
        const bone = this.pose.skeleton.indexOf(this.appendages.rename(hold));
        this.grabbed = { target, bone };
      }
    }
    const lost = strikes.length === 0 && !this.tags.includes('holding');
    if (signals.includes('release') || lost) this.grabbed = undefined;
  }

  private sufferRain(world: Surroundings, dt: number): void {
    const wet = world.rain >= RAIN_THRESHOLD && !isSheltered(world.shelters, this.mover.position);
    this.soaked = wet ? this.soaked + world.rain * dt : Math.max(0, this.soaked - dt * DRYING);
    const scald = this.state?.scald ?? 0;
    if (scald === 0 || !wet) return;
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

  /** 身子挪一步，柱子、墙和台沿挡得住它。 */
  private travel(intent: MoveIntent, world: Surroundings, focus: Target | undefined, dt: number): void {
    const { mover, girth } = this;
    const from = [...mover.position];
    const walked = mover.mode === 'walk';
    const footing = this.legs?.footing(mover, this.values, world.ground, dt);
    mover.update(intent, this.authoredMove(), { ground: world.ground, footing }, dt);
    if (mover.mode !== 'walk') return;
    const { feelers } = this.definition.config;
    const speed = vec3.length(mover.velocity);
    sidestep(mover.position, feelers, { pose: this.pose, solids: world.solids ?? [], speed, girth }, dt);
    // 刚落地的那一步还没走，不管台沿
    const ledge = walked ? this.ledge : undefined;
    confine(mover, { from, girth, ledge, goal: focus?.position[1] }, world, dt);
  }

  /** 动作目标加上各种叠加，再过弹簧。 */
  private animate(focus: Target | undefined, dt: number): void {
    const { target } = this.player;
    const goal = this.appendages.redirect(target);
    this.appendages.adjust(goal, this.vitals.limbs, this.mover.mode === 'attached');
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
    const { pose, mover, values, legs, appendages } = this;
    const reach = this.radius + LEG_ROOM;
    const solids = (world.solids ?? []).filter((box) => isNear(box, mover.position, reach));
    const nearby = { ...world, solids };
    const stepLegs = (): Footfall[] => legs?.step(pose, values, mover, nearby, dt) ?? [];
    let footfalls = this.settled ? stepLegs() : [];
    this.definition.rig.spin(values, this.turned, dt);
    this.definition.rig.apply(values, this.turned, pose);
    appendages.placeBody(pose, mover, values, nearby, dt);
    pose.updateWorld();
    if (mover.mode !== 'attached') this.bumpers?.apply(pose, world.ground);
    if (!this.settled) {
      legs?.reset(mover, values, world.ground);
      footfalls = stepLegs();
    }
    const solveLegs = (): void => {
      this.legError = legs?.solve(pose, values, nearby, dt) ?? 0;
    };
    // 长条身体的腿长在触腕上，触腕先动；别的怪触腕长在身上，腿先把身体撑住。
    if (!appendages.spine) solveLegs();
    const { grabbed } = this;
    appendages.move({ pose, values, world, focus, limbs: this.vitals.limbs, grabbed }, mover, dt);
    if (appendages.spine) solveLegs();
    this.sway?.update(mover, legs?.gait.feet ?? [], footfalls, dt);
    if (!this.settled) this.previousPose.copyFrom(pose);
    this.settled = true;
    return footfalls;
  }

  private updateEmitters(): void {
    this.emitters.clear();
    const active = [
      ...Object.entries(this.state?.emit ?? {}),
      ...this.meters.emissions(),
      ...this.steady.map(([name, channel]) => [name, saturate(this.values[channel])] as const),
      ...this.player.activeEmitters(this.values).map(({ emitter, strength }) => [emitter, strength] as const),
    ];
    for (const [written, strength] of active) {
      const name = this.appendages.rename(written);
      this.emitters.set(name, Math.max(strength, this.emitters.get(name) ?? 0));
    }
  }
}

/** 跳上去挂着的怪，链子放多长算到位，占全长的比例。 */
const HOOKED = 0.9;

/** 挂着的时候，脚底比吊点低多少米。 */
function hangingDrop({ config: { suspension }, rig }: CreatureDefinition): number {
  if (!suspension) return 0;
  const [first] = boneNames(rig.tentacles.get(suspension.tentacle)!);
  const socket = rig.skeleton.bindPosition[rig.skeleton.indexOf(first)][1];
  return socket + rig.max[rig.channels.indexOf(suspension.length)] * HOOKED;
}

function posedAs(behavior: BehaviorConfig, posture: string): BehaviorConfig {
  const { initial, states } = behavior;
  return { ...behavior, states: { ...states, [initial]: { ...states[initial], posture } } };
}
