import { z } from 'zod';
import { isSheltered, RAIN_THRESHOLD } from '../creature/surroundings.ts';
import { DEGREES, wrapAngle } from '../math/scalar.ts';
import { horizontalDistance, vec3, yawDirection, yawOf } from '../math/vector.ts';
import { build, part, type PartType } from './registry.ts';
import { hasShelter } from './shelters.ts';
import type { Situation } from './situation.ts';
import { Wayfinder, wayOut } from './wayfinding.ts';

export interface Condition {
  /** 进入状态时重新抽随机量。 */
  enter?(situation: Situation): void;
  test(situation: Situation): boolean;
}

const bounds = z.strictObject({ min: z.number().default(-Infinity), max: z.number().default(Infinity) });
type Bounds = z.output<typeof bounds>;
const within = (value: number, { min, max }: Bounds): boolean => value >= min && value <= max;
const test = (check: (situation: Situation) => boolean): Condition => ({ test: check });

const CONDITIONS: Readonly<Record<string, PartType<Condition>>> = {
  /** 与目标边到边的水平距离，米。没有目标时不成立。 */
  distance: part(bounds, (range) =>
    test(({ actor, target }) => {
      if (!target) return false;
      const gap = horizontalDistance(actor.mover.position, target.position) - actor.radius - target.radius;
      return within(gap, range);
    }),
  ),
  /** 目标走多快，米/秒：站住了才好下手。 */
  targetSpeed: part(bounds, (range) =>
    test(({ target }) => !!target && within(Math.hypot(target.velocity[0], target.velocity[2]), range)),
  ),
  /** 目标偏离正前方多少度，左为正。写 `abs: true` 只看大小。 */
  bearing: part(bounds.extend({ abs: z.boolean().default(false) }), ({ abs, ...range }) =>
    test(({ actor, target }) => {
      if (!target) return false;
      const direction = vec3.sub(target.position as number[], actor.mover.position);
      const angle = wrapAngle(yawOf(direction) - actor.mover.yaw) / DEGREES;
      return within(abs ? Math.abs(angle) : angle, range);
    }),
  ),
  /** dry 没雨也没预警；incoming 预警中；falling 正在下。 */
  rain: part(
    z.union([z.enum(['dry', 'incoming', 'falling']), z.strictObject({ incoming: z.number().positive() })]),
    (phase) =>
      test(({ world }) => {
        const falling = world.rain > RAIN_THRESHOLD;
        const warning = typeof phase === 'object' ? phase.incoming : WARNING_SECONDS;
        const incoming = !falling && world.rainIn <= warning;
        if (phase === 'falling') return falling;
        return phase === 'dry' ? !falling && !incoming : incoming;
      }),
  ),
  sheltered: part(z.boolean(), (expected) =>
    test(({ actor, world }) => isSheltered(world.shelters, actor.mover.position) === expected),
  ),
  /** 在这个状态里待够了多久，秒；写两个数就每次随机取一个。 */
  time: part(z.union([z.number(), z.tuple([z.number(), z.number()])]), (value) => {
    let limit = 0;
    return {
      enter: ({ random }) => {
        limit = typeof value === 'number' ? value : random.range(...value);
      },
      test: ({ memory }) => memory.stateTime >= limit,
    };
  }),
  /** 单次动作播完了。 */
  motionDone: part(z.literal(true), () => test(({ actor }) => actor.player.playing === undefined)),
  /** 某个状态（或一组）的冷却已过。去往冷却中的状态本来就会被跳过，这里给别的判断用。 */
  ready: part(z.string(), (state) => test(({ memory }) => (memory.cooldowns.get(state) ?? 0) <= 0)),
  /** 剩余血量比例，Boss 分阶段靠它。 */
  health: part(bounds, (range) => test(({ actor }) => within(actor.vitals.fraction, range))),
  /** 水位、炉温、压力这类量在不在范围里。 */
  meter: part(bounds.extend({ name: z.string() }), ({ name, ...range }) =>
    test(({ actor }) => within(actor.meters.read(name), range)),
  ),
  /** 这一步发生了某件事。 */
  signal: part(z.string(), (name) => test(({ memory }) => memory.signals.has(name))),
  arrived: part(z.literal(true), () => test(({ memory }) => memory.arrived)),
  /** 在地上走、在半空、挂在别处。 */
  mode: part(z.enum(['walk', 'leap', 'attached']), (mode) => test(({ actor }) => actor.mover.mode === mode)),
  /** 待着或打算去的位置没了：蟹死了、壳扣上了、雨棚塌了。 */
  slotLost: part(z.literal(true), () =>
    test(({ memory: { slot }, slots }) => slot !== undefined && !(slots.has(slot) && slot.open())),
  ),
  /** 附近有没有这一类空位。 */
  slot: part(z.strictObject({ kind: z.string(), within: z.number().positive() }), ({ kind, within: reach }) =>
    test(({ actor, slots }) => slots.nearest(kind, actor.mover.position, reach, actor.id) !== undefined),
  ),
  /**
   * 附近带某个标记的同伴（不算自己）有几只。同时出手的上限、三只一起钉鞋、
   * 等跟在身边的跟上来，都用它。
   */
  peers: part(
    bounds.extend({ tag: z.string(), within: z.number().positive().default(Infinity) }),
    ({ tag, within: reach, ...range }) =>
      test(({ actor, peers }) => {
        const count = peers.filter(
          ({ id, mover, tags }) =>
            id !== actor.id &&
            tags.includes(tag) &&
            horizontalDistance(mover.position, actor.mover.position) <= reach,
        ).length;
        return within(count, range);
      }),
  ),
  /** 进这个状态以来挨了这么多伤害。 */
  hurt: part(z.number().positive(), (amount) => test(({ memory }) => memory.damageTaken >= amount)),
  /** 比目标的脚底高多少米：吊得太高，甩过去也够不着人。 */
  above: part(bounds, (range) =>
    test(({ actor, target }) => !!target && within(actor.mover.position[1] - target.position[1], range)),
  ),
  /**
   * 从这儿下地能不能走到目标跟前：中间隔着炉筒、他站在够不着的台子上就不成立。
   * 还躲着、挂着的从出去落脚的地方算起，ahead 和 `dropDown` 的一样。detour 是最多肯多绕几米。查起来慢，写在别的条件后面。
   */
  route: part(
    z.strictObject({ ahead: z.number().min(0).optional(), detour: z.number().min(0).optional() }),
    ({ ahead, detour }) => {
      const finder = new Wayfinder(detour);
      return {
        enter: () => finder.forget(),
        test: (situation) => {
          const { actor, target, world } = situation;
          return !!target && !!finder.next(situation, target.position, wayOut(actor, world, ahead));
        },
      };
    },
  ),
  /** 往目标的方向 ahead 米处，地面比脚下高多少，米：要不要爬上去。 */
  rise: part(bounds.extend({ ahead: z.number().positive() }), ({ ahead, ...range }) =>
    test(({ actor, target, world }) => {
      if (!target) return false;
      const from = actor.mover.position;
      const direction = yawDirection(yawOf(vec3.sub(target.position as number[], from)));
      const height = world.ground.project(vec3.addScaled(from, direction, ahead)).position[1];
      return within(height - from[1], range);
    }),
  ),
  /** 有好一阵没做过某件事了：上次进这个状态之后，至少又出了几招。没做过也算。 */
  overdue: part(z.strictObject({ state: z.string(), attacks: z.int().positive() }), ({ state, attacks }) =>
    test(({ memory }) => (memory.attacksSince.get(state) ?? Infinity) >= attacks),
  ),
  /** 雨里连着淋了多少秒。 */
  soaked: part(bounds, (range) => test(({ actor }) => within(actor.soaked, range))),
  /** 从管子里出来，身子还有一截在里面：这时掉头会倒着钻进墙里。 */
  emerging: part(z.boolean(), (expected) => test(({ actor }) => actor.emerging === expected)),
  /** 沿着横梁或管子挪到头了。 */
  railEnd: part(z.literal(true), () => test(({ actor }) => actor.mover.atRailEnd)),
  /** 有几条肢体断了或正松着。 */
  limbs: part(bounds.extend({ state: z.enum(['severed', 'loose']) }), ({ state, ...range }) =>
    test(({ actor }) => within(actor.vitals.limbs.count(state), range)),
  ),
  /** 附近有身子进得去的躲雨处。 */
  shelter: part(z.strictObject({ within: z.number().positive() }), ({ within: reach }) =>
    test(({ actor, world }) => hasShelter(world, actor.mover.position, actor.radius, reach)),
  ),
};

/** 天气给的预警时间，秒。 */
const WARNING_SECONDS = 5;

export const conditionSchema = z.record(z.string(), z.unknown());
const lasting = z.strictObject({ seconds: z.number().positive(), when: conditionSchema });

/** 一个对象里的几项要同时成立；另外认 `any: [...]`、`not: {...}` 和
 * `lasting: { seconds, when }`（一直成立了这么久）。空对象恒成立。 */
export function compileCondition(config: Readonly<Record<string, unknown>>): Condition {
  const parts = Object.entries(config).map(([name, params]): Condition => {
    if (name === 'any') {
      const options = z.array(conditionSchema).min(1).parse(params).map(compileCondition);
      return group(options, (situation) => options.some((option) => option.test(situation)));
    }
    if (name === 'lasting') {
      const { seconds, when } = lasting.parse(params);
      const inner = compileCondition(when);
      let held = 0;
      // 每条规则每一步只查一次，所以在这里累计时间。
      return group(
        [inner],
        (situation) => {
          held = inner.test(situation) ? held + situation.dt : 0;
          return held >= seconds;
        },
        () => {
          held = 0;
        },
      );
    }
    if (name === 'not') {
      const inner = compileCondition(conditionSchema.parse(params));
      return group([inner], (situation) => !inner.test(situation));
    }
    return build(CONDITIONS, name, params);
  });
  return group(parts, (situation) => parts.every((condition) => condition.test(situation)));
}

function group(
  parts: readonly Condition[],
  check: (situation: Situation) => boolean,
  reset?: () => void,
): Condition {
  return {
    enter: (situation) => {
      reset?.();
      for (const condition of parts) condition.enter?.(situation);
    },
    test: check,
  };
}
