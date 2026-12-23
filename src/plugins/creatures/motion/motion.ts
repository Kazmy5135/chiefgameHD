import { mirrorName } from '../rig/mirror.ts';
import type { Rig } from '../rig/rig.ts';
import type { Gate, MotionConfig, MotionsConfig } from './motionSchema.ts';
import { type Key, Track } from './track.ts';

/** 编译好的动作：每个通道一条曲线，通道已换成下标。 */
export interface Motion {
  readonly name: string;
  readonly config: MotionConfig;
  readonly tracks: ReadonlyMap<number, Track>;
  /** 最慢的一节比根部晚多少秒；动作要等它也收完才算完。 */
  readonly tail: number;
}

export function compileMotions(configs: MotionsConfig, rig: Rig): Map<string, Motion> {
  return new Map(
    Object.entries(configs).map(([name, config]) => {
      const resolved =
        'mirrorOf' in config ? mirrorMotion(source(configs, name, config.mirrorOf), rig) : config;
      try {
        const tracks = compileTracks(resolved, rig);
        const hits = resolved.hits.flatMap((hit) =>
          rig.skeleton.match(hit.bone).map((bone) => ({ ...hit, bone })),
        );
        const tail = Math.max(0, ...[...tracks.keys()].map((channel) => rig.delays[channel]));
        return [name, { name, config: { ...resolved, hits }, tracks, tail }];
      } catch (error) {
        throw new Error(`动作 ${name} 有问题：${(error as Error).message}`, { cause: error });
      }
    }),
  );
}

function source(configs: MotionsConfig, name: string, from: string): MotionConfig {
  const config = configs[from];
  if (!config || 'mirrorOf' in config)
    throw new Error(`动作 ${name} 要镜像的 ${from} 不存在，或它自己也是镜像`);
  return config;
}

function compileTracks(config: MotionConfig, rig: Rig): Map<number, Track> {
  const { channels, min, max } = rig;
  const keys = new Map<number, Key[]>();
  const starts = new Map<number, number>();
  const ordered = [...config.keys].sort((a, b) => a.at - b.at);
  for (const { at, ease, pose } of ordered) {
    // 写明了缓动的，从上一个关键姿态才开始动；没写的从头慢慢过去。
    const before = ease === 'auto' ? undefined : ordered.findLast((key) => key.at < at);
    if (at > config.duration) throw new Error(`关键帧 ${at} 秒超出了时长 ${config.duration} 秒`);
    for (const [pattern, value] of Object.entries(pose)) {
      channels.match(pattern).forEach((channel, order) => {
        if (value < min[channel] || value > max[channel]) {
          const range = `${min[channel]} 到 ${max[channel]}`;
          throw new Error(`${at} 秒处 ${channels.names[channel]} 写了 ${value}，范围是 ${range}`);
        }
        const time = Math.min(at + order * (config.stagger[pattern] ?? 0), config.duration);
        const track = keys.get(channel) ?? [];
        if (track.length === 0) starts.set(channel, before ? time - (at - before.at) : 0);
        // 同一时刻写了两次就听后写的：先用 `*` 定全体，再单独改其中一个。
        if (track.at(-1)?.time === time) track.pop();
        track.push({ time, value, weight: 1, ease });
        keys.set(channel, track);
      });
    }
  }
  return new Map(
    [...keys].map(([channel, track]) => [channel, new Track(closeEnds(track, starts.get(channel)!, config))]),
  );
}

/** 单次动作的头尾接回站姿，start 是离开站姿的时刻；循环动作把首尾接成一圈。 */
function closeEnds(keys: readonly Key[], start: number, { duration, loop }: MotionConfig): Key[] {
  const first = keys[0];
  const last = keys.at(-1)!;
  if (loop) {
    const head = first.time > 0 ? [{ ...last, time: last.time - duration }] : [];
    const tail = last.time < duration ? [{ ...first, time: first.time + duration }] : [];
    return [...head, ...keys, ...tail];
  }
  const head = first.time > 0 ? [{ ...first, time: start, weight: 0 }] : [];
  const tail = last.time < duration ? [{ ...last, time: duration, weight: 0, ease: 'auto' as const }] : [];
  return [...head, ...keys, ...tail];
}

function mirrorMotion(config: MotionConfig, rig: Rig): MotionConfig {
  const flip = ([x, y, z]: readonly [number, number, number]): [number, number, number] => [-x, y, z];
  const flipGate = (gate: Gate | undefined): Gate | undefined =>
    gate && { ...gate, channel: mirrorName(gate.channel) };
  return {
    ...config,
    keys: config.keys.map((key) => ({
      ...key,
      pose: Object.fromEntries(
        Object.entries(key.pose).map(([name, value]) => [
          mirrorName(name),
          rig.antisymmetric.has(name) ? -value : value,
        ]),
      ),
    })),
    stagger: Object.fromEntries(
      Object.entries(config.stagger).map(([name, value]) => [mirrorName(name), value]),
    ),
    hits: config.hits.map((hit) => ({
      ...hit,
      gate: flipGate(hit.gate),
      bone: mirrorName(hit.bone),
      offset: flip(hit.offset),
    })),
    warnings: config.warnings.map((warning) => ({
      ...warning,
      gate: flipGate(warning.gate),
      bone: warning.bone && mirrorName(warning.bone),
      tentacle: warning.tentacle && mirrorName(warning.tentacle),
      offset: flip(warning.offset),
      end: warning.end && flip(warning.end),
    })),
    emit: config.emit.map((emission) => ({
      ...emission,
      gate: flipGate(emission.gate),
      emitter: mirrorName(emission.emitter),
    })),
  };
}
