import type { Random } from '#engine';
import { z } from 'zod';
import type { Limbs } from '../combat/limbs.ts';
import { horizontalDistance, quat, type Vec3, vec3 } from '../math/vector.ts';
import { Grasp } from '../modules/grasp.ts';
import { nearestHold } from '../modules/hand.ts';
import { Spine } from '../modules/spine.ts';
import { LayDown } from '../modules/layDown.ts';
import { SpringChain } from '../modules/springChain.ts';
import type { Strand } from '../modules/strand.ts';
import { Suspension } from '../modules/suspension.ts';
import { Tentacle } from '../modules/tentacle.ts';
import type { Pose } from '../rig/pose.ts';
import { Burrow } from './burrow.ts';
import type { CreatureDefinition } from './definition.ts';
import type { Hold, Wall } from './holds.ts';
import type { Mover } from './mover.ts';
import { SeveredLimb } from './severedLimb.ts';
import type { Surroundings, Target } from './surroundings.ts';

/** 靠抓着东西的腕吊住身体：松一条就往那边坠一点。 */
export const supportSchema = z.strictObject({
  /** 几条腕抓着算吊稳了。 */
  hands: z.int().positive(),
  /** 一条都没抓住时一共坠多少米、往空的那侧偏多少米、歪多少度。 */
  down: z.number(),
  side: z.number(),
  roll: z.number(),
});

export type SupportConfig = z.output<typeof supportSchema>;

export interface AppendageStep {
  readonly pose: Pose;
  readonly values: ArrayLike<number>;
  readonly world: Surroundings;
  readonly focus: Target | undefined;
  readonly limbs: Limbs;
  /** 正抓着的人和抓着他的骨头。 */
  readonly grabbed: { readonly target: string; readonly bone: number } | undefined;
}

/** 伸直了也够不着的抓点不去抓，按腕长的比例。 */
const GRASP_RANGE = 0.96;

/** 身上靠位置而不是角度定形状的东西：被动的尾巴、触腕、管身、吊着身体的链子、抓东西的手。 */
export class Appendages {
  readonly tentacles: ReadonlyMap<string, Tentacle>;
  readonly spine: Spine | undefined;
  readonly suspension: Suspension | undefined;
  readonly severed = new Map<string, SeveredLimb>();
  private readonly definition: CreatureDefinition;
  private readonly chains: readonly { readonly chain: SpringChain; readonly reach: number | undefined }[];
  private readonly grasps: readonly Grasp[];
  private readonly limp: readonly LayDown[];
  private readonly burrow = new Burrow();
  /** 这一步触腕和身子要避开的墙。 */
  private walls: readonly Wall[] = [];
  private bases: Readonly<Record<string, Vec3[]>> = {};
  /** 掉头之后，写给一头的通道换到另一头：第 i 个通道的目标从哪一个取。 */
  readonly swapped: readonly number[];
  private settled = false;
  private teleports = 0;

  constructor(definition: CreatureDefinition, random: Random) {
    const { rig, config } = definition;
    this.definition = definition;
    this.tentacles = new Map(
      [...rig.tentacles].map(([id, tentacle]) => [id, new Tentacle(rig, id, tentacle, random.fork())]),
    );
    this.spine = config.spine && new Spine(config.spine, rig);
    this.suspension = config.suspension && new Suspension(config.suspension, rig.channels);
    this.chains = [...rig.chains.values()].map((chain) => ({
      chain: new SpringChain(rig.skeleton, chain),
      reach: chain.reach === undefined ? undefined : rig.channels.indexOf(chain.reach),
    }));
    this.grasps = [...rig.grasps.values()].map((grasp) => new Grasp(rig, grasp));
    this.limp = config.layDown.map((limb) => LayDown.of(limb, rig.skeleton));
    this.swapped = rig.channels.names.map((name) =>
      rig.channels.indexOf(this.spine?.counterpart(name) ?? name),
    );
  }

  /** 动作里写的名字指的是哪根骨头、哪条触腕。 */
  rename(name: string): string {
    return this.spine?.flipped ? this.spine.counterpart(name) : name;
  }

  /** 复制一份动作目标；掉了头就把两头对调。 */
  redirect(target: Float64Array): Float64Array {
    if (!this.spine?.flipped) return Float64Array.from(target);
    return Float64Array.from(this.swapped, (from) => target[from]);
  }

  /** 伤势和吊着的状态改写动作目标：抓不住的松手，断了的不动，身体往没抓住的那侧坠。 */
  adjust(goal: Float64Array, limbs: Limbs, hanging: boolean): void {
    const { channels } = this.definition.rig;
    for (const id of this.tentacles.keys()) {
      const state = limbs.state(id);
      if (state === 'whole') continue;
      const set = (name: string, value: number): void => {
        goal[channels.indexOf(`${id}.${name}`)] = value;
      };
      for (const name of ['grip', 'reach', 'wrap']) set(name, 0);
      set('limp', state === 'loose' ? 0.9 : 0.55);
    }
    const { support } = this.definition.config;
    if (!support || !hanging || !this.settled) return;
    let held = 0;
    let lean = 0;
    for (const { hand, config } of this.tentacles.values()) {
      if (!config.grip) continue;
      held += hand.strength;
      lean -= Math.sign(config.grip.at[0]) * hand.strength;
    }
    const lost = Math.max(0, 1 - held / support.hands);
    goal[channels.indexOf('body.y')] -= support.down * lost;
    goal[channels.indexOf('body.x')] += (support.side * lean) / support.hands;
    // 往 +X 那侧塌是绕 -Z 转。
    goal[channels.indexOf('body.roll')] -= (support.roll * lean) / support.hands;
  }

  /** 定下整只怪此刻在哪：站着的跟着移动模块，吊着的荡，管身沿着路。 */
  placeBody(pose: Pose, mover: Mover, values: ArrayLike<number>, world: Surroundings, dt: number): void {
    const { spine, suspension } = this;
    this.walls = this.barriers(world, mover);
    if (this.teleports !== mover.teleports) {
      this.teleports = mover.teleports;
      this.settled = false;
      for (const tentacle of this.tentacles.values()) tentacle.reset();
      for (const limb of this.limp) limb.reset();
    }
    if (spine) {
      if (!this.settled) spine.reset(mover);
      this.bases = spine.place(pose, mover, values, { ground: world.ground, walls: this.walls }, dt);
      return;
    }
    vec3.copy(mover.position, pose.originPosition);
    quat.copy(mover.rotation, pose.originRotation);
    if (!suspension) return;
    if (mover.hung) {
      if (!this.settled) suspension.settle(mover.position, values);
      suspension.update(mover.position, mover.yaw, values, dt);
      suspension.place(pose, this.socket(suspension), mover.yaw);
      mover.hanging = { position: [...pose.originPosition], rotation: [...pose.originRotation] };
      return;
    }
    mover.hanging = undefined;
    pose.updateWorld();
    const root = this.tentacles.get(suspension.config.tentacle)!.strand.bones[0];
    suspension.rest(pose.worldPosition[root]);
  }

  /** 身体和腿都摆好之后，让链条和触腕跟上。 */
  move(step: AppendageStep, mover: Mover, dt: number): void {
    const { pose, values, focus } = step;
    this.updateHands(step, dt);
    for (const { chain, reach } of this.chains) {
      if (!this.settled) chain.reset(pose);
      const pull = focus && reach !== undefined && { target: focus.position, weight: values[reach] };
      chain.update(pose, pull || undefined, dt);
    }
    for (const [id, tentacle] of this.tentacles) {
      this.updateTentacle(id, tentacle, step, mover, dt);
    }
    this.spine?.carry((id) => this.tentacles.get(id)!.strand.points, step.world.ground, dt);
    for (const limb of this.severed.values()) limb.update(pose, step.world, dt);
    this.settled = true;
    pose.updateWorld();
    for (const grasp of this.grasps) grasp.solve(pose, values);
    if (this.grasps.length > 0) pose.updateWorld();
    for (const limb of this.limp) limb.apply(pose, step.world.ground);
  }

  /** 从断口分开：根上留着的一截照旧动，掉下来的归自己。 */
  sever(id: string, node: number): void {
    const tentacle = this.tentacles.get(id);
    if (!tentacle || this.severed.has(id)) return;
    const [near, far] = tentacle.strand.split(this.definition.rig.skeleton, node);
    tentacle.strand = near;
    this.severed.set(id, new SeveredLimb(far));
  }

  /** 卷着人的那条腕把人放在卷的正中，不是放在骨头上。 */
  graspCenter(bone: number): Readonly<Vec3> | undefined {
    return this.ownerOf(bone)?.graspCenter;
  }

  /** 手心离抓点最远差多少米；没在抓就是 0。 */
  get graspError(): number {
    return Math.max(0, ...this.grasps.map(({ error }) => error));
  }

  /** 长条身子从墙里钻出来，还有一截没出来。 */
  get emerging(): boolean {
    return this.burrow.halfway;
  }

  /** 全部还能动的节点链，测试和调试用。 */
  get strands(): readonly Strand[] {
    return [...this.tentacles.values()].map(({ strand }) => strand);
  }

  private socket({ config }: Suspension): Readonly<Vec3> {
    const root = this.tentacles.get(config.tentacle)!.strand.bones[0];
    return this.definition.rig.skeleton.bindPosition[root];
  }

  private ownerOf(bone: number): Tentacle | undefined {
    return [...this.tentacles.values()].find(
      ({ strand, config }) => config.coil > 0 && strand.bones.includes(bone),
    );
  }

  /** 触腕要避开的墙：场景里标出来的，长条的身子还有身边的柱子和墙。 */
  private barriers({ solids = [], walls = [] }: Surroundings, { mode }: Mover): readonly Wall[] {
    if (!this.spine) return walls;
    const points = this.strands.flatMap((strand) => strand.points);
    return [...walls, ...this.burrow.outside(solids, points, mode !== 'walk' || !this.settled)];
  }

  private updateTentacle(
    id: string,
    tentacle: Tentacle,
    { pose, values, world, focus, grabbed }: AppendageStep,
    mover: Mover,
    dt: number,
  ): void {
    const hung = this.suspension?.config.tentacle === id && mover.hung;
    const carrying = grabbed !== undefined && this.ownerOf(grabbed.bone) === tentacle;
    const held = carrying ? world.targets.find((target) => target.id === grabbed.target) : undefined;
    tentacle.update(
      {
        pose,
        values,
        target: held ?? this.targetOf(tentacle, pose, world, focus),
        ground: world.ground,
        walls: this.walls,
        carrying,
        base: this.bases[id],
        pin: hung ? mover.position : undefined,
      },
      dt,
    );
  }

  private targetOf(
    { config, strand }: Tentacle,
    pose: Pose,
    { targets }: Surroundings,
    focus: Target | undefined,
  ): Target | undefined {
    if (config.target === 'focus' || !focus) return focus;
    // 伸直了也碰不着的不算，不然整条腕会绷着指向远处。
    const length = strand.lengths.reduce((sum, value) => sum + value, 0);
    const distance = ({ position }: Target): number => horizontalDistance(position, pose.originPosition);
    const near = targets.filter((target) => distance(target) <= length);
    return [...near].sort((a, b) => distance(b) - distance(a))[0] ?? focus;
  }

  private updateHands({ pose, values, world, limbs }: AppendageStep, dt: number): void {
    const { channels } = this.definition.rig;
    const taken = new Set<Hold>();
    for (const { hand } of this.tentacles.values()) if (hand.hold) taken.add(hand.hold);
    for (const [id, tentacle] of this.tentacles) {
      const { hand, config } = tentacle;
      if (!config.grip) continue;
      const wanted = values[channels.indexOf(`${id}.grip`)] > 0.5 && limbs.state(id) === 'whole';
      const others = [...this.tentacles.values()].some((other) => other !== tentacle && other.hand.moving);
      const ideal = tentacle.idealHold(pose);
      const next = wanted ? this.chooseHold(tentacle, ideal, pose, world, taken, others) : undefined;
      if (next !== hand.hold) {
        if (next && !this.settled) hand.grab(next);
        else if (!hand.moving || !next) hand.move(next, tentacle.contactPoint);
        if (hand.hold) taken.add(hand.hold);
      }
      hand.update(tentacle.contactPoint, dt);
    }
  }

  private chooseHold(
    tentacle: Tentacle,
    ideal: Readonly<Vec3>,
    pose: Pose,
    { holds = [] }: Surroundings,
    taken: ReadonlySet<Hold>,
    othersMoving: boolean,
  ): Hold | undefined {
    const { hold, moving } = tentacle.hand;
    const { kind, stride } = tentacle.config.grip!;
    if (hold && holds.includes(hold)) {
      const fits = vec3.distance(hold.position as Vec3, ideal as Vec3) <= stride;
      if (fits || moving || othersMoving) return hold;
    }
    const length = tentacle.strand.lengths.reduce((sum, value) => sum + value, 0);
    const root = pose.worldPosition[tentacle.strand.bones[0]];
    const near = holds.filter(({ position }) => vec3.distance(position as Vec3, root) < length * GRASP_RANGE);
    return nearestHold(near, kind, ideal, taken) ?? hold;
  }
}
