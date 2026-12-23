import { z } from 'zod';
import type { MoveIntent } from '../creature/mover.ts';
import type { ShelterBox } from '../creature/surroundings.ts';
import { clamp, wrapAngle } from '../math/scalar.ts';
import { horizontalDistance, type Vec3, vec3, yawDirection } from '../math/vector.ts';
import { part, type PartType } from './registry.ts';
import { STAY, type Situation } from './situation.ts';
import { facingFor, goTowards, HEADINGS, orbit, yawToTarget } from './steering.ts';

/** 状态里持续在做的事：决定往哪走、朝哪看。 */
export interface Activity {
  enter?(situation: Situation): void;
  update(situation: Situation): MoveIntent;
}

const pair = z.tuple([z.number(), z.number()]);
const heading = z.enum(HEADINGS).default('front');
const speed = z.number().positive();

const leapToSlot = z.strictObject({
  time: z.number().positive(),
  height: z.number().min(0),
  kind: z.string().optional(),
  within: z.number().positive().default(6),
});

export const ACTIVITIES: Readonly<Record<string, PartType<Activity>>> = {
  /** 原地转身对着目标；`side` 是拿身体侧面对着，哪侧近用哪侧。 */
  face: part(z.strictObject({ side: z.boolean().default(false) }), ({ side }) => ({
    update: (situation) => {
      const facing = yawToTarget(situation);
      if (!side || facing === undefined) return { velocity: [0, 0, 0], facing };
      const off = wrapAngle(situation.actor.mover.yaw - facing);
      return { velocity: [0, 0, 0], facing: facing + (off >= 0 ? Math.PI / 2 : -Math.PI / 2) };
    },
  })),

  /** 绕着目标横移，隔一阵换个方向、停一下。 */
  strafe: part(z.strictObject({ distance: pair, speed, switchEvery: pair, pause: pair }), (params) => {
    let side = 1;
    let wait = 0;
    let pause = 0;
    return {
      enter: ({ random }) => {
        side = random.next() < 0.5 ? -1 : 1;
        wait = random.range(...params.switchEvery);
        pause = 0;
      },
      update: (situation) => {
        const { random, dt } = situation;
        wait -= dt;
        pause -= dt;
        if (wait <= 0) {
          side = -side;
          pause = random.range(...params.pause);
          wait = pause + random.range(...params.switchEvery);
        }
        const velocity: Vec3 = pause > 0 ? [0, 0, 0] : orbit(situation, params.distance, params.speed, side);
        return { velocity, facing: yawToTarget(situation) };
      },
    };
  }),

  /** 走向目标，边到边剩 stop 米停下。 */
  approach: part(z.strictObject({ speed, stop: z.number().min(0), heading }), (params) => ({
    update: (situation) => {
      const { actor, target, memory } = situation;
      if (!target) return STAY;
      const away = vec3.normalize(vec3.sub(actor.mover.position, target.position as Vec3));
      const gap = params.stop + actor.radius + target.radius;
      const goal = vec3.addScaled(target.position as Vec3, away, gap);
      const { intent, remaining } = goTowards(situation, goal, params.speed, params.heading);
      const tooClose = horizontalDistance(actor.mover.position, target.position) <= gap;
      if (remaining > 0 && !tooClose) return intent;
      memory.arrived = true;
      return { velocity: [0, 0, 0], facing: yawToTarget(situation) };
    },
  })),

  /** 认准进状态那一刻的方向直冲，中途不拐弯：给人躲的机会。 */
  charge: part(z.strictObject({ speed, heading, overshoot: z.number().min(0) }), (params) => {
    let goal: Vec3 = [0, 0, 0];
    let facing: number | undefined;
    return {
      enter: (situation) => {
        const { actor, target, memory } = situation;
        memory.arrived = false;
        const from = actor.mover.position;
        const offset = target ? vec3.sub(target.position as Vec3, from) : yawDirection(actor.mover.yaw);
        offset[1] = 0;
        goal = vec3.addScaled(vec3.add(from, offset), vec3.normalize(offset), params.overshoot);
        facing = facingFor(situation, offset, params.heading);
      },
      update: (situation) => {
        const { intent, remaining } = goTowards(situation, goal, params.speed, 'front');
        situation.memory.arrived ||= remaining === 0;
        return { ...intent, facing };
      },
    };
  }),

  /** 在附近随便走走，走一段停一段。 */
  wander: part(z.strictObject({ speed, radius: z.number().positive(), rest: pair, heading }), (params) => {
    let home: Vec3 = [0, 0, 0];
    let goal: Vec3 = [0, 0, 0];
    let rest = 0;
    return {
      enter: ({ actor, random }) => {
        home = [...actor.mover.position];
        goal = [...home];
        rest = random.range(...params.rest);
      },
      update: (situation) => {
        const { random, dt } = situation;
        const { intent, remaining } = goTowards(situation, goal, params.speed, params.heading);
        if (remaining > 0) return intent;
        rest -= dt;
        if (rest > 0) return STAY;
        rest = random.range(...params.rest);
        const step = yawDirection(random.range(-Math.PI, Math.PI));
        goal = vec3.addScaled(home, step, params.radius * Math.sqrt(random.next()));
        return STAY;
      },
    };
  }),

  /** 去最近的躲雨处，在里面随机挑个位置，不挤成一堆。 */
  seekShelter: part(z.strictObject({ speed, heading }), (params) => {
    let goal: Vec3 | undefined;
    return {
      enter: ({ actor, world, random, memory }) => {
        memory.arrived = false;
        goal = nearestShelter(world.shelters, actor.mover.position, actor.radius, () => random.range(-1, 1));
      },
      update: (situation) => {
        if (!goal) return STAY;
        const { intent, remaining } = goTowards(situation, goal, params.speed, params.heading);
        situation.memory.arrived ||= remaining === 0;
        return intent;
      },
    };
  }),

  /** 走到没有遮挡的地方去，至少走 travel 米；挑近的、不用大转身的。 */
  seekExposure: part(
    z.strictObject({ speed, heading, travel: z.number().min(0), clearance: z.number().min(0) }),
    (params) => {
      let goal: Vec3 | undefined;
      return {
        enter: ({ actor, world, memory }) => {
          memory.arrived = false;
          goal = nearestOpening(world.shelters, actor.mover, params.travel, params.clearance);
        },
        update: (situation) => {
          if (!goal) return STAY;
          const { intent, remaining } = goTowards(situation, goal, params.speed, params.heading);
          situation.memory.arrived ||= remaining === 0;
          return intent;
        },
      };
    },
  ),

  /** 占一个空位并跑到它底下；位置没了就重新找。 */
  seekSlot: part(
    z.strictObject({
      kind: z.string(),
      within: z.number().positive(),
      speed,
      stop: z.number().min(0),
      heading,
    }),
    (params) => ({
      enter: ({ memory }) => {
        memory.arrived = false;
        memory.slot = undefined;
      },
      update: (situation) => {
        const { actor, memory, slots } = situation;
        if (!memory.slot || !slots.has(memory.slot) || !memory.slot.open()) {
          memory.slot = slots.nearest(params.kind, actor.mover.position, params.within, actor.id);
          if (memory.slot) slots.claim(memory.slot, actor.id);
        }
        if (!memory.slot) return STAY;
        const { intent, remaining } = goTowards(
          situation,
          memory.slot.read().position,
          params.speed,
          params.heading,
        );
        memory.arrived = remaining <= params.stop;
        return intent;
      },
    }),
  ),

  /** 跳到占好的位置上；写了 kind 就先另占一个最近的。 */
  leapToSlot: part(leapToSlot, (params) => ({
    enter: ({ actor, memory, slots }) => {
      if (params.kind !== undefined) {
        memory.slot = slots.nearest(params.kind, actor.mover.position, params.within, actor.id);
        if (memory.slot) slots.claim(memory.slot, actor.id);
      }
      if (memory.slot) actor.mover.startLeap(memory.slot, params.time, params.height);
    },
    update: () => STAY,
  })),

  /** 扑向目标脚下，最多跳 reach 米。落点在起跳时定死，提前量按 lead 秒算。 */
  leapAtTarget: part(
    z.strictObject({
      time: z.number().positive(),
      height: z.number().min(0),
      reach: z.number().positive(),
      lead: z.number().min(0),
    }),
    (params) => ({
      enter: ({ actor, target, world, slots }) => {
        slots.release(actor.id);
        const from = actor.mover.position;
        const goal = target
          ? vec3.addScaled(target.position as Vec3, target.velocity as Vec3, params.lead)
          : vec3.add(from, yawDirection(actor.mover.yaw));
        const offset = vec3.sub(goal, from);
        offset[1] = 0;
        const distance = Math.max(vec3.length(offset), 1e-6);
        const landing = vec3.addScaled(from, offset, Math.min(1, params.reach / distance));
        actor.mover.startLeap(world.ground.project(landing).position, params.time, params.height);
      },
      update: () => STAY,
    }),
  ),

  /** 朝着现在的方向一直走，不看目标：拖着人走、逃开。 */
  goStraight: part(z.strictObject({ speed }), (params) => {
    let facing = 0;
    return {
      enter: ({ actor }) => {
        facing = actor.mover.yaw;
      },
      update: () => ({ velocity: vec3.scale(yawDirection(facing), params.speed), facing }),
    };
  }),

  /** 沿着待的横梁挪到目标头顶上；within 米以内算到了。 */
  followRail: part(z.strictObject({ speed, within: z.number().positive() }), (params) => ({
    update: ({ actor, target, memory }) => {
      const { rail, position } = actor.mover;
      if (!rail || !target) return STAY;
      const along = vec3.dot(vec3.sub(target.position as Vec3, position), rail);
      memory.arrived = Math.abs(along) <= params.within;
      if (memory.arrived) return STAY;
      return { velocity: vec3.scale(rail, Math.sign(along) * params.speed) };
    },
  })),

  /** 从另一个同类位置冒出来：管子从别的法兰钻出来。优先挑没人占的、离目标近的。 */
  emerge: part(z.strictObject({ kind: z.string(), within: z.number().positive() }), (params) => ({
    enter: ({ actor, memory, slots, target }) => {
      const near = target?.position ?? actor.mover.position;
      const slot = slots.nearest(params.kind, near, params.within, actor.id);
      if (!slot) return;
      memory.slot = slot;
      slots.claim(slot, actor.id);
      actor.mover.attach(slot);
    },
    update: () => STAY,
  })),

  /** 从挂着的地方跳回地面，落在附近；写了 ahead 就落在正前方那么远。 */
  dropDown: part(
    z.strictObject({
      time: z.number().positive(),
      height: z.number().min(0),
      scatter: pair.default([0, 0]),
      ahead: z.number().min(0).optional(),
    }),
    (params) => ({
      enter: ({ actor, memory, random, slots, world }) => {
        slots.release(actor.id);
        memory.slot = undefined;
        const { yaw, position } = actor.mover;
        const heading = params.ahead === undefined ? random.range(-Math.PI, Math.PI) : yaw;
        const distance = params.ahead ?? random.range(...params.scatter);
        const landing = vec3.addScaled(position, yawDirection(heading), distance);
        actor.mover.startLeap(world.ground.project(landing).position, params.time, params.height);
      },
      update: () => STAY,
    }),
  ),
};

/** 露天的候选点：四周这么多个方向，由近到远每隔一步找一个。 */
const OPENING_DIRECTIONS = 16;
const OPENING_STEP = 0.5;
const OPENING_REACH = 20;
/** 转身一弧度顶走多少米路。 */
const OPENING_TURN_COST = 1.5;

function nearestOpening(
  shelters: readonly ShelterBox[],
  { position, yaw }: { readonly position: Readonly<Vec3>; readonly yaw: number },
  travel: number,
  clearance: number,
): Vec3 | undefined {
  const covered = ([x, , z]: Vec3): boolean =>
    shelters.some(
      ({ min, max }) =>
        x > min[0] - clearance && x < max[0] + clearance && z > min[2] - clearance && z < max[2] + clearance,
    );
  let best: Vec3 | undefined;
  let bestCost = Infinity;
  for (let i = 0; i < OPENING_DIRECTIONS; i++) {
    const turn = wrapAngle((i / OPENING_DIRECTIONS) * 2 * Math.PI);
    const direction = yawDirection(yaw + turn);
    for (let distance = travel; distance <= OPENING_REACH; distance += OPENING_STEP) {
      const point = vec3.addScaled(position as Vec3, direction, distance);
      if (covered(point)) continue;
      const cost = distance + Math.abs(turn) * OPENING_TURN_COST;
      if (cost < bestCost) [best, bestCost] = [point, cost];
      break;
    }
  }
  return best;
}

function nearestShelter(
  shelters: readonly ShelterBox[],
  position: Readonly<Vec3>,
  radius: number,
  scatter: () => number,
): Vec3 | undefined {
  const inside = shelters.map(({ min, max }) => {
    const fit = (axis: 0 | 2): number => {
      const half = Math.max(0, (max[axis] - min[axis]) / 2 - radius);
      const center = (min[axis] + max[axis]) / 2;
      return clamp(position[axis], center - half, center + half) + scatter() * half * 0.3;
    };
    return [fit(0), min[1], fit(2)];
  });
  const distances = inside.map((point) => horizontalDistance(point, position));
  return inside[distances.indexOf(Math.min(...distances))];
}
