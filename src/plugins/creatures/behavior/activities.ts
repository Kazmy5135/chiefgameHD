import { z } from 'zod';
import { DEGREES, wrapAngle } from '../math/scalar.ts';
import { horizontalDistance, type Vec3, vec3, yawDirection } from '../math/vector.ts';
import { part, type PartType } from './registry.ts';
import { nearestOpening, nearestShelter } from './shelters.ts';
import { type Activity, STAY } from './situation.ts';
import { SLOT_ACTIVITIES } from './slotActivities.ts';
import { goAround, Wayfinder } from './wayfinding.ts';
import { facingFor, goTowards, HEADINGS, orbit, surround, yawToTarget } from './steering.ts';

const pair = z.tuple([z.number(), z.number()]);
const heading = z.enum(HEADINGS).default('front');
const speed = z.number().positive();
/** 有墙和柱子挡着就绕过去；不写就直着走，让墙挡着滑。 */
const detour = z.boolean().default(false);

export const ACTIVITIES: Readonly<Record<string, PartType<Activity>>> = {
  ...SLOT_ACTIVITIES,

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
  strafe: part(
    z.strictObject({ distance: pair, speed, switchEvery: pair, pause: pair, detour }),
    (params) => {
      let side = 1;
      let wait = 0;
      let pause = 0;
      const finder = new Wayfinder();
      return {
        enter: ({ random }) => {
          finder.forget();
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
          const around = params.detour && goAround(finder, situation, params.speed, 'front');
          if (around) return around;
          const velocity: Vec3 =
            pause > 0 ? [0, 0, 0] : orbit(situation, params.distance, params.speed, side);
          return { velocity, facing: yawToTarget(situation) };
        },
      };
    },
  ),

  /** 和带 tag 标记的同伴一起围住目标，间隔自己拉匀，一起绕着转；turn 是度/秒。 */
  surround: part(
    z.strictObject({
      tag: z.string(),
      distance: z.number().min(0),
      speed,
      turn: z.number().default(0),
      within: z.number().positive().default(5),
    }),
    ({ tag, within, turn, ...ring }) => ({
      update: (situation) => {
        const { actor, peers } = situation;
        const others = peers
          .filter(({ id, tags }) => id !== actor.id && tags.includes(tag))
          .map(({ mover }) => mover.position)
          .filter((position) => horizontalDistance(position, actor.mover.position) <= within);
        const velocity = surround(situation, others, { ...ring, turn: turn * DEGREES });
        return { velocity, facing: yawToTarget(situation) };
      },
    }),
  ),

  /** 走向目标，边到边剩 stop 米停下。 */
  approach: part(z.strictObject({ speed, stop: z.number().min(0), heading, detour }), (params) => {
    const finder = new Wayfinder();
    return {
      enter: () => finder.forget(),
      update: (situation) => {
        const { actor, target, memory } = situation;
        if (!target) return STAY;
        const around = params.detour && goAround(finder, situation, params.speed, params.heading);
        if (around) return around;
        const away = vec3.normalize(vec3.sub(actor.mover.position, target.position as Vec3));
        const gap = params.stop + actor.radius + target.radius;
        const goal = vec3.addScaled(target.position as Vec3, away, gap);
        const { intent, remaining } = goTowards(situation, goal, params.speed, params.heading);
        const tooClose = horizontalDistance(actor.mover.position, target.position) <= gap;
        if (remaining > 0 && !tooClose) return intent;
        memory.arrived = true;
        return { velocity: [0, 0, 0], facing: yawToTarget(situation) };
      },
    };
  }),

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
        goal = nearestShelter(world, actor.mover.position, actor.radius, () => random.range(-1, 1));
      },
      update: (situation) => {
        if (!goal) return STAY;
        const { intent, remaining } = goTowards(situation, goal, params.speed, params.heading);
        situation.memory.arrived ||= remaining === 0;
        return intent;
      },
    };
  }),

  /** 走到没有遮挡的地方去，至少走 travel 米；挑近的、不用大转身的、路上不擦着墙的。 */
  seekExposure: part(
    z.strictObject({ speed, heading, travel: z.number().min(0), clearance: z.number().min(0) }),
    (params) => {
      let goal: Vec3 | undefined;
      return {
        enter: ({ actor, world, memory }) => {
          memory.arrived = false;
          goal = nearestOpening(world, actor.mover, params.travel, params.clearance, actor.radius);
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
};
