import type { Random } from '#engine';
import { Inertializer } from '../dynamics/inertializer.ts';
import type { Rig } from '../rig/rig.ts';
import type { Motion } from './motion.ts';
import type { Gate, HitWindow, WarningWindow } from './motionSchema.ts';

interface Playback {
  readonly motion: Motion;
  readonly rate: number;
  time: number;
  /** 上一步结束时的时间，用来判断这一步跨过了哪些时刻。 */
  previous: number;
  /** 动作开始那一刻身体离站姿差多少，按通道；动作的开头从那里出发。 */
  gap?: Float64Array;
}

/** 两头互换以后，用多久过渡到新的分工，秒。 */
const SWAP_BLEND = 0.2;

/**
 * 两层：底下是循环的站姿，上面是单次的动作，动作只盖住自己写了的通道。
 * 任何切换都交给惯性化混合，所以可以在任意时刻打断。
 */
export class MotionPlayer {
  /** 这一步各通道的目标值。 */
  readonly target: Float64Array;
  /** 播过多少次单次动作；变了就是又出了一招，哪怕是同一招。 */
  playCount = 0;
  private readonly rig: Rig;
  private readonly motions: ReadonlyMap<string, Motion>;
  private readonly random: Random;
  private readonly inertializer: Inertializer;
  private posture: Playback | undefined;
  private action: Playback | undefined;

  constructor(rig: Rig, motions: ReadonlyMap<string, Motion>, random: Random) {
    this.rig = rig;
    this.motions = motions;
    this.random = random;
    this.target = Float64Array.from(rig.rest);
    this.inertializer = new Inertializer(rig.channels.size);
  }

  /** 正在做的单次动作的名字。 */
  get playing(): string | undefined {
    return this.action?.motion.name;
  }

  isLoop(name: string): boolean {
    return this.find(name).config.loop;
  }

  setPosture(name: string): void {
    if (this.posture?.motion.name === name) return;
    const motion = this.find(name);
    if (!motion.config.loop) throw new Error(`站姿 ${name} 要写 loop: true`);
    // 从随机的相位开始，两只同时进入同一站姿也不会同步。
    this.posture = this.start(motion, this.random.range(0, motion.config.duration));
    this.inertializer.trigger(motion.config.blend);
  }

  play(name: string): void {
    const motion = this.find(name);
    if (motion.config.loop) throw new Error(`动作 ${name} 是循环的，要当站姿用`);
    this.action = this.start(motion, 0);
    this.playCount++;
    this.inertializer.trigger(motion.config.blend);
  }

  stop(blend: number): void {
    if (!this.action) return;
    this.action = undefined;
    this.inertializer.trigger(blend);
  }

  /** 身体两头互换：每一头接着做它正在做的，动作里的名字从下一步起指另一头。 */
  permute(from: readonly number[]): void {
    this.target.set(from.map((source) => this.target[source]));
    const gap = this.action?.gap;
    gap?.set(from.map((source) => gap[source]));
    this.inertializer.permute(from, SWAP_BLEND);
  }

  /** 返回这一步经过的信号名。 */
  update(dt: number): string[] {
    const signals = [...this.advance(this.posture, dt), ...this.advance(this.action, dt)];
    const before = this.action && !this.action.gap ? this.target.slice() : undefined;
    this.target.set(this.rig.rest);
    this.write(this.posture);
    // 换站姿和起动作常常在同一步：要是从新站姿出发，会先往反方向冲一下。
    if (this.action && before) this.action.gap = before.map((value, i) => value - this.target[i]);
    this.write(this.action);
    // 弹回站姿是动作曲线的一部分，播完时已经和站姿重合，不用再混合。
    if (this.action && this.action.time >= this.action.motion.config.duration + this.action.motion.tail)
      this.action = undefined;
    this.inertializer.update(this.target, dt);
    return signals;
  }

  /** values 是各通道此刻的实际值，窗口上的 gate 看它。 */
  activeHits(values: ArrayLike<number>): HitWindow[] {
    return this.within(values, (config) => config.hits);
  }

  activeWarnings(values: ArrayLike<number>): WarningWindow[] {
    return this.within(values, (config) => config.warnings);
  }

  activeEmitters(values: ArrayLike<number>): { emitter: string; strength: number }[] {
    return this.within(values, (config) => config.emit);
  }

  private within<T extends { from: number; to: number; gate?: Gate | undefined }>(
    values: ArrayLike<number>,
    select: (config: Motion['config']) => readonly T[],
  ): T[] {
    const open = (gate: Gate | undefined): boolean => {
      if (!gate) return true;
      const value = values[this.rig.channels.indexOf(gate.channel)];
      return value >= gate.min && value <= gate.max;
    };
    return [this.posture, this.action].flatMap((playback) =>
      playback
        ? select(playback.motion.config).filter(
            ({ from, to, gate }) => playback.time >= from && playback.time <= to && open(gate),
          )
        : [],
    );
  }

  private find(name: string): Motion {
    const motion = this.motions.get(name);
    if (!motion) throw new Error(`没有动作 ${name}，已有：${[...this.motions.keys()].join('、')}`);
    return motion;
  }

  private start(motion: Motion, time: number): Playback {
    const { variation } = motion.config;
    return { motion, rate: 1 + this.random.range(-variation, variation), time, previous: time };
  }

  private advance(playback: Playback | undefined, dt: number): string[] {
    if (!playback) return [];
    const { config, tail } = playback.motion;
    const { duration, loop, signals } = config;
    playback.previous = playback.time;
    const next = playback.time + dt * playback.rate;
    const passed = signals
      .filter(({ at }) => (at >= playback.previous && at < next) || (loop && at < next - duration))
      .map(({ name }) => name);
    playback.time = loop ? next % duration : Math.min(next, duration + tail);
    return passed;
  }

  private write(playback: Playback | undefined): void {
    if (!playback) return;
    for (const [channel, track] of playback.motion.tracks) {
      const time = playback.time - this.rig.delays[channel];
      const { loop, duration } = playback.motion.config;
      const wrapped = loop && time < 0 ? time + duration : time;
      const base = this.target[channel];
      this.target[channel] = track.sample(wrapped, base, base + (playback.gap?.[channel] ?? 0));
    }
  }
}
