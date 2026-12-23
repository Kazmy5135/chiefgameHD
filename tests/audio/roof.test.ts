import { describe, expect, it } from 'vitest';
import { loadAudioConfig } from '../../src/plugins/audio/config.ts';
import { passed, roofOver, wallDelay } from '../../src/plugins/audio/scene/roof.ts';
import { readContent } from '../../tools/lib/content.ts';

const { soundscape } = loadAudioConfig(readContent());

describe('头顶是什么', () => {
  it('露天、腌肉棚、锅炉肚子、桥拱各是各的', () => {
    expect(roofOver(soundscape, [15.8, 0.3, -28], false)).toBe('open');
    expect(roofOver(soundscape, [14.6, 0.5, -7.6], true)).toBe('tin');
    expect(roofOver(soundscape, [14.5, 0.3, -30], true)).toBe('drum');
    expect(roofOver(soundscape, [-20, -0.1, -62], true)).toBe('stone');
  });

  it('雨墙先到桥，最后到闸门', () => {
    expect(wallDelay(soundscape, -75)).toBe(0);
    expect(wallDelay(soundscape, 22)).toBeGreaterThan(wallDelay(soundscape, -46));
    expect(wallDelay(soundscape, 99)).toBe(soundscape.wall.seconds);
  });
});

describe('到点响一次', () => {
  it('经过才算，绕过一轮也算，倒回去、跳过去不算', () => {
    expect(passed(60.99, 61.01, 61, 90)).toBe(true);
    expect(passed(61.01, 61.03, 61, 90)).toBe(false);
    expect(passed(89.99, 0.01, 0, 90)).toBe(true);
    expect(passed(62, 60, 61, 90)).toBe(false);
    expect(passed(30, 76, 61, 90)).toBe(false);
    expect(passed(61, 61, 61, 90)).toBe(false);
  });
});
