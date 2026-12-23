import { lerp, smoothstep } from '../../creatures/kit.ts';
import type { Pace } from './strideSchema.ts';

/** 离地先往后甩，过了一半翘起脚尖准备落地。 */
export function swingPitch(
  t: number,
  { from, kick, to }: { from: number; kick: number; to: number },
): number {
  const peak = 0.32;
  if (t < peak) return lerp(from, Math.max(from, kick), smoothstep(t / peak));
  return lerp(Math.max(from, kick), to, smoothstep((t - peak) / (0.92 - peak)));
}

export function paceAt(paces: readonly Pace[], speed: number): Pace {
  const next = paces.findIndex((pace) => pace.speed >= speed);
  if (next === 0) return paces[0];
  if (next < 0) return paces.at(-1)!;
  const [slow, fast] = [paces[next - 1], paces[next]];
  const share = (speed - slow.speed) / (fast.speed - slow.speed);
  const mix = (key: keyof Pace): number => lerp(slow[key], fast[key], share);
  return {
    speed,
    period: mix('period'),
    duty: mix('duty'),
    lift: mix('lift'),
    strike: mix('strike'),
    push: mix('push'),
    kick: mix('kick'),
  };
}
