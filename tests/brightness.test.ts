import sharp from 'sharp';
import { expect, test } from 'vitest';
import { describeBlackout, describeWhiteout } from '../tools/play/brightness.ts';

/** 深灰的画面，左边 share 这么宽的一条是 color。 */
function frame(share: number, color: string): Promise<Buffer> {
  const [width, height] = [960, 540];
  const strip = {
    create: { width: Math.round(width * share), height, channels: 3 as const, background: color },
  };
  return sharp({ create: { width, height, channels: 3, background: '#303438' } })
    .composite([{ input: strip, left: 0, top: 0 }])
    .png()
    .toBuffer();
}

test('一小片灯光过曝是正常的，大面积才算整屏白', async () => {
  expect(await describeWhiteout(await frame(0.05, '#fff'))).toBeUndefined();
  expect(await describeWhiteout(await frame(0.4, '#fff'))).toBe('画面 40% 过曝');
});

test('大片亮橙色的灯光不算', async () => {
  expect(await describeWhiteout(await frame(0.6, '#ffb040'))).toBeUndefined();
});

test('夜里大片暗处是正常的，几乎全暗才算盖了黑幕', async () => {
  expect(await describeBlackout(await frame(0.7, '#0c0806'))).toBeUndefined();
  expect(await describeBlackout(await frame(0.9, '#0c0806'))).toBe('画面 90% 是黑的');
});
