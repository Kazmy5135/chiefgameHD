import { describe, expect, it } from 'vitest';
import { Random } from '../../src/engine/core/random.ts';
import { buildWaves, packWaves, WAVE_COUNT } from '../../src/plugins/water-rain/water/waveSpectrum.ts';

const swell = {
  tile: 9.6,
  wavelength: [0.22, 3.2] as [number, number],
  slope: { calm: 0.022, storm: 0.075 },
  heading: 25,
  spread: 75,
};

describe('水面起伏', () => {
  const waves = buildWaves(swell, new Random(7));

  it('同一个种子每次一样', () => {
    expect(buildWaves(swell, new Random(7))).toEqual(waves);
  });

  it('波互不重复，能无缝平铺，波长在范围内', () => {
    expect(new Set(waves.map((w) => `${w.cyclesX},${w.cyclesZ}`)).size).toBe(WAVE_COUNT);
    for (const wave of waves) {
      expect(Number.isInteger(wave.cyclesX) && Number.isInteger(wave.cyclesZ)).toBe(true);
      const length = (2 * Math.PI) / wave.wavenumber;
      expect(length).toBeGreaterThan(0.2);
      expect(length).toBeLessThan(4.8);
    }
  });

  it('打包后的均方根坡度等于要求的值，与时间无关', () => {
    for (const time of [0, 12.5, 100000]) {
      const packed = packWaves(waves, time, 0.05);
      const variance = waves.reduce(
        (sum, { wavenumber }, i) => sum + (packed[i * 4 + 3] * wavenumber) ** 2 / 2,
        0,
      );
      expect(Math.sqrt(variance)).toBeCloseTo(0.05, 5);
      for (let i = 0; i < waves.length; i++) expect(Math.abs(packed[i * 4 + 2])).toBeLessThan(2 * Math.PI);
    }
  });

  it('波长范围太窄时直接报错', () => {
    expect(() => buildWaves({ ...swell, wavelength: [9.5, 9.6], spread: 0 }, new Random(1))).toThrow(
      '凑不出',
    );
  });
});
