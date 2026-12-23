import type { QualityTier } from '#engine';
import { z } from 'zod';

/** 给人选的档位；capture 只给截图用。 */
export const PLAY_TIERS = ['low', 'medium', 'high'] as const satisfies readonly QualityTier[];
export type PlayTier = (typeof PLAY_TIERS)[number];

const KEY = 'chiefgame.settings';

const settingsSchema = z.object({
  quality: z.enum(PLAY_TIERS).catch('high'),
  /** 总音量、音乐、音效，0 到 1；后两样各自再乘总音量。 */
  volume: z.number().min(0).max(1).catch(0.8),
  music: z.number().min(0).max(1).catch(0.8),
  effects: z.number().min(0).max(1).catch(1),
  /** 鼠标灵敏度的倍数，1 是默认。 */
  sensitivity: z.number().min(0.2).max(3).catch(1),
});

export type SettingsData = Readonly<z.output<typeof settingsSchema>>;

/** 人调过的设置，记在本机。改归界面，读的一方每次现取，或者订阅改动。 */
export class Settings {
  private data: SettingsData;
  private readonly storage: Storage;
  private readonly listeners = new Set<(data: SettingsData) => void>();

  constructor(storage: Storage) {
    this.storage = storage;
    this.data = settingsSchema.parse(readJson(storage, KEY) ?? {});
  }

  get quality(): PlayTier {
    return this.data.quality;
  }

  get volume(): number {
    return this.data.volume;
  }

  get music(): number {
    return this.data.music;
  }

  get effects(): number {
    return this.data.effects;
  }

  get sensitivity(): number {
    return this.data.sensitivity;
  }

  change(changes: Partial<SettingsData>): void {
    this.data = { ...this.data, ...changes };
    this.storage.setItem(KEY, JSON.stringify(this.data));
    for (const listener of this.listeners) listener(this.data);
  }

  /** 马上调一次，以后每次改动再调。 */
  subscribe(listener: (data: SettingsData) => void): void {
    this.listeners.add(listener);
    listener(this.data);
  }
}

/** 本机存的东西可能被人改坏，坏了当没有。 */
export function readJson(storage: Storage, key: string): unknown {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null');
  } catch {
    return undefined;
  }
}

let shared: Settings | undefined;

/** 全页共用的那一份。镜头读 `sensitivity`，声音订阅 `volume`。 */
export function playerSettings(): Settings {
  return (shared ??= new Settings(localStorage));
}
