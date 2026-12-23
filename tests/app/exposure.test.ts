import { expect, it } from 'vitest';
import { adaptExposure } from '../../src/plugins/world/exposure.ts';

it('走进暗处，眼睛几秒里慢慢适应；走出来快得多；帧率不影响快慢', () => {
  const after = (from: number, to: number, seconds: number, fps: number): number => {
    let offset = from;
    for (let i = 0; i < seconds * fps; i++) offset = adaptExposure(offset, to, 1 / fps);
    return offset;
  };
  expect(after(0, 4.5, 0.1, 60)).toBeLessThan(0.5);
  expect(after(0, 4.5, 5, 60)).toBeGreaterThan(4.4);
  expect(after(4.5, 0, 1.5, 60)).toBeLessThan(0.2);
  expect(after(0, 4.5, 1, 30)).toBeCloseTo(after(0, 4.5, 1, 120), 5);
});
