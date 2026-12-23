import type { Track } from '../config.ts';

/** 低于这个就当没声，分贝。 */
export const SILENT = -50;

export function amplitude(decibels: number): number {
  return decibels <= SILENT ? 0 : 10 ** (decibels / 20);
}

/** 关键帧之间直线插值，两头保持。 */
export function sampleTrack(track: Track, time: number): number {
  const next = track.findIndex(([at]) => at > time);
  if (next < 0) return track[track.length - 1][1];
  if (next === 0) return track[0][1];
  const [[from, a], [to, b]] = [track[next - 1], track[next]];
  return a + ((b - a) * (time - from)) / (to - from);
}
