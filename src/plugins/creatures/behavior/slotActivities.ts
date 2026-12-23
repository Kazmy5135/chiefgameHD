import { z } from 'zod';
import { reachable } from '../creature/obstacles.ts';
import type { Slot } from '../creature/slots.ts';
import type { Surroundings } from '../creature/surroundings.ts';
import { DEGREES } from '../math/scalar.ts';
import { horizontalDistance, rotate, type Vec3, UP, vec3, yawDirection, yawOf } from '../math/vector.ts';
import { part, type PartType } from './registry.ts';
import { type Activity, type Actor, STAY } from './situation.ts';
import { goTowards, HEADINGS, yawToTarget } from './steering.ts';

const pair = z.tuple([z.number(), z.number()]);
const heading = z.enum(HEADINGS).default('front');
const speed = z.number().positive();

/** 头顶朝上不到这么多，算趴在墙上；从墙上往外跳时左右最多偏多少，弧度。 */
const WALL = 0.5;
const OFF_WALL = 0.9;

const leapToSlot = z.strictObject({
  time: z.number().positive(),
  height: z.number().min(0),
  kind: z.string().optional(),
  within: z.number().positive().default(6),
});

/** 跟「位置」打交道的活动：跑去占、跳上去、在上面挪、跳下来。 */
export const SLOT_ACTIVITIES: Readonly<Record<string, PartType<Activity>>> = {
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

  /** 扑向目标脚下，最多跳 reach 米，落在离他中心 short 米的跟前；0 是正落在他身上。落点在起跳时定死，提前量按 lead 秒算。 */
  leapAtTarget: part(
    z.strictObject({
      time: z.number().positive(),
      height: z.number().min(0),
      reach: z.number().positive(),
      lead: z.number().min(0),
      short: z.number().min(0).default(0),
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
        const wanted = Math.max(0, distance - params.short);
        const landing = vec3.addScaled(from, offset, Math.min(wanted, params.reach) / distance);
        actor.mover.startLeap(footingAt(landing, actor, world), params.time, params.height);
      },
      update: () => STAY,
    }),
  ),

  /** 沿着待的横梁挪到目标头顶上；within 米以内算到了。没有横梁可挪就在原地等他走到底下。吊着的一路转着看他。 */
  followRail: part(z.strictObject({ speed, within: z.number().positive() }), (params) => ({
    update: (situation) => {
      const { actor, target, memory } = situation;
      const { rail, position } = actor.mover;
      const facing = yawToTarget(situation);
      if (!target) return STAY;
      if (!rail) {
        memory.arrived = horizontalDistance(target.position, position) <= params.within;
        return { ...STAY, facing };
      }
      const along = vec3.dot(vec3.sub(target.position as Vec3, position), rail);
      memory.arrived = Math.abs(along) <= params.within;
      const pace = memory.arrived ? 0 : Math.sign(along) * params.speed;
      return { velocity: vec3.scale(rail, pace), facing };
    },
  })),

  /**
   * 盘在别人身上时顺着圈绕，直到头转到目标那一侧；差 within 度以内算到了。
   * 头要拐出去才对着人，所以停在目标那一侧再过去 past 度。
   */
  windToTarget: part(
    z.strictObject({ speed, within: z.number().positive(), past: z.number().default(0) }),
    (params) => ({
      update: ({ actor, target, memory }) => {
        const { winding } = actor.mover;
        if (!winding || !target) return STAY;
        const gap = winding.toward(target.position, params.past * DEGREES);
        memory.arrived = Math.abs(gap) <= params.within * DEGREES;
        const pace = memory.arrived ? 0 : Math.sign(gap) * params.speed;
        return { velocity: vec3.scale(winding.tangent, pace) };
      },
    }),
  ),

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

  /** 从挂着的地方跳回地面，落在附近；写了 ahead 就落在正前方那么远。time 和 height 是矮处的，越高落得越久。 */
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
        const { yaw, position, rotation } = actor.mover;
        const away = rotate(UP, rotation);
        // 趴在墙上的往墙外跳，吊着的随便往哪边
        const spread = away[1] < WALL ? OFF_WALL : Math.PI;
        const around = (away[1] < WALL ? yawOf(away) : 0) + random.range(-spread, spread);
        const heading = params.ahead === undefined ? around : yaw;
        const distance = params.ahead ?? random.range(...params.scatter);
        const landing = footingAt(vec3.addScaled(position, yawDirection(heading), distance), actor, world);
        // 起跳那点高度不够落差的四分之一，落地就不是越落越快，而是被人往下按
        const height = Math.max(params.height, (position[1] - landing[1]) / 4);
        const time = params.height > 0 ? params.time * Math.sqrt(height / params.height) : params.time;
        actor.mover.startLeap(landing, time, height);
      },
      update: () => STAY,
    }),
  ),

  /** 骑到目标头上，跟着他走。离头顶 height 米，花 time 秒落稳。 */
  cling: part(z.strictObject({ time: z.number().positive(), height: z.number().default(0) }), (params) => ({
    enter: ({ actor, target, slots }) => {
      if (!target) return;
      const { yaw } = actor.mover;
      const head: Slot = {
        kind: 'head',
        perch: true,
        open: () => true,
        read: () => ({
          position: vec3.addScaled(target.position as Vec3, UP as Vec3, target.height + params.height),
          up: UP,
          forward: yawDirection(yaw),
        }),
      };
      slots.release(actor.id);
      actor.mover.startLeap(head, params.time, 0);
    },
    update: () => STAY,
  })),
};

/** 跳下来踩在哪：地面上，不进柱子、不翻到墙那边。 */
function footingAt(point: Vec3, { girth, mover }: Actor, { ground, solids }: Surroundings): Vec3 {
  const { position } = ground.project(point);
  return girth > 0 ? ground.project(reachable(mover.position, position, girth, solids)).position : position;
}
