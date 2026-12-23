import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BossState } from '../../src/game/index.ts';
import { Weather, weatherCycleSchema } from '../../src/engine/weather/weather.ts';
import { loadAudioConfig } from '../../src/plugins/audio/config.ts';
import { sampleTrack, SILENT } from '../../src/plugins/audio/mix/decibels.ts';
import { readContent } from '../../tools/lib/content.ts';

const content = readContent();
const config = loadAudioConfig(content);
const { soundscape, bank } = config;
const weather = new Weather(content.load('weather/scald_cycle', weatherCycleSchema));
const level = (sound: string, phase: number): number =>
  sampleTrack(soundscape.layers.find((layer) => layer.sound === sound)!.level, phase);

/** 腕松了、快断、断了，不写在动作里，由 combat/limbs.ts 发。 */
const LIMB_SIGNALS = ['loose', 'tearing', 'severed'];

describe('声音的配置', () => {
  it('代码里直接写的名字，cues.json 里都有', () => {
    const source = readFileSync('src/plugins/audio/scene/hunterSounds.ts', 'utf8');
    // 表里的 wood: 'step_wood'，和 play('roll')、? 'cut_through' : 'cut'
    const names = [...source.matchAll(/(?::|\?|\(|=) ?'([a-z]+(?:_[a-z]+)*)'(?=[,;) :])/g)].map(
      ([, name]) => name,
    );
    const cues = names.filter((name) => name in bank.sounds || name.includes('_'));
    const events = ['creature_died', 'eaves_sovereign', 'false_eaves'];
    expect(cues.length).toBeGreaterThan(25);
    for (const name of cues) if (!events.includes(name)) expect(config.cues.has(name), name).toBe(true);
  });

  it('cues.json 里每一条都有人用', () => {
    const users = [
      'content/audio/soundscape.json',
      'content/audio/creatures.json',
      'src/plugins/audio/scene/hunterSounds.ts',
    ].map((file) => readFileSync(file, 'utf8'));
    const isUsed = (name: string): boolean =>
      users.some((text) => text.includes(`"${name}"`) || text.includes(`'${name}'`));
    expect([...config.cues.keys()].filter((name) => !isUsed(name))).toEqual([]);
  });

  it('素材都在，总量不超过 15 MB', () => {
    const files = Object.values(bank.tapes).map((path) => `public/assets/${path}`);
    for (const file of files) expect(existsSync(file), file).toBe(true);
    // 没拉 LFS 的地方文件只有一行指针，量出来偏小，不会误报
    const total = files.reduce((sum, file) => sum + statSync(file).size, 0);
    expect(total).toBeLessThan(15e6);
  });

  it('每一层跟着天气走：下大雨时轰鸣最响，没雨时听不见；没风时没有风声', () => {
    for (let phase = 0; phase < 90; phase += 0.5) {
      const { rain, wind } = weather.sample(phase);
      if (rain > 0.95 && phase < 85) expect(level('rain_roar', phase), `${phase} 秒`).toBeGreaterThan(-6);
      if (rain === 0 && phase > 2)
        expect(level('rain_roar', phase), `${phase} 秒`).toBeLessThanOrEqual(SILENT);
      if (Math.hypot(...wind) === 0) expect(level('wind', phase), `${phase} 秒`).toBeLessThanOrEqual(SILENT);
    }
  });

  it('雨墙和画面上的是同一道', () => {
    const { wall } = JSON.parse(readFileSync('content/rain/black_rain.json', 'utf8')) as {
      wall: { start: number; end: number; threshold: number };
    };
    expect([soundscape.wall.from, soundscape.wall.to]).toEqual([wall.start, wall.end]);
    const { start, seconds } = soundscape.wall;
    expect(weather.sample(start).rain).toBeCloseTo(wall.threshold);
    expect(weather.sample(start + seconds).rain).toBe(1);
  });

  it.each(Object.entries(config.creatures))('%s 的状态和信号，它自己真的会有', (name, voice) => {
    const read = (file: string): string => readFileSync(`content/creatures/${name}/${file}.json`, 'utf8');
    const { states } = JSON.parse(read('behavior')) as { states: Record<string, unknown> };
    for (const state of [...Object.keys(voice.states), ...Object.keys(voice.loops)])
      expect(Object.keys(states)).toContain(state);
    const motions = read('motions');
    for (const signal of Object.keys(voice.signals))
      if (!LIMB_SIGNALS.includes(signal)) expect(motions).toContain(`"${signal}"`);
  });

  it('旧王战每一段，几层音乐都写了多响', () => {
    const { sounds, levels } = config.music.king!;
    const stages: readonly BossState['stage'][] = ['legs', 'drag', 'hard', 'soft', 'dying'];
    for (const stage of stages) expect(levels[stage], stage).toHaveLength(sounds.length);
  });
});
