import type { VolumeName, Volumes } from './mix/desk.ts';

let current: Volumes = { master: 0.85, music: 0.8, effects: 1 };
let version = 0;

/** 三条音量现在各是多少，0–1。 */
export function volumes(): Volumes {
  return current;
}

/** 界面拖音量条时调，马上生效。记不记得住归界面的设置。 */
export function setVolume(name: VolumeName, value: number): void {
  current = { ...current, [name]: Math.min(Math.max(value, 0), 1) };
  version++;
}

/** 每改一次加一，声音系统靠它知道要不要重新调。 */
export function volumesVersion(): number {
  return version;
}
