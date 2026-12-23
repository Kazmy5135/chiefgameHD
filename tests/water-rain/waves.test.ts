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

  const slopes = (time: number, agitation: number): number[] => {
    const packed = packWaves(waves, time, swell.slope, agitation);
    return waves.map(({ wavenumber }, i) => packed[i * 4 + 3] * wavenumber);
  };
  const rootMeanSquare = (values: readonly number[]): number =>
    Math.sqrt(values.reduce((sum, slope) => sum + slope ** 2 / 2, 0));

  it('全静和最乱时，均方根坡度等于配置的两头，与时间无关', () => {
    for (const time of [0, 12.5, 100000]) {
      expect(rootMeanSquare(slopes(time, 0))).toBeCloseTo(swell.slope.calm, 5);
      expect(rootMeanSquare(slopes(time, 1))).toBeCloseTo(swell.slope.storm, 5);
      const packed = packWaves(waves, time, swell.slope, 1);
      for (let i = 0; i < waves.length; i++) expect(Math.abs(packed[i * 4 + 2])).toBeLessThan(2 * Math.PI);
    }
  });

  it('慢慢静下来时短波比长波先静', () => {
    const settling = slopes(0, 0.4);
    expect(settling.at(-1)).toBeLessThan(settling[0] * 0.8);
    expect(rootMeanSquare(settling)).toBeGreaterThan(rootMeanSquare(slopes(0, 0.1)));
  });

  it('波长范围太窄时直接报错', () => {
    expect(() => buildWaves({ ...swell, wavelength: [9.5, 9.6], spread: 0 }, new Random(1))).toThrow(
      '凑不出',
    );
  });
});
