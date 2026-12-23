import { describe, expect, it } from 'vitest';
import {
  averageLab,
  blockAverages,
  colorDifference,
  linearToLab,
  sampleLab,
  structuralSimilarity,
  toLab,
} from '../tools/compare/metrics.ts';
import { parseSamples } from '../tools/layout/shots.ts';
import { judge } from '../tools/review/verdict.ts';

const WIDTH = 32;

/** 左半边 a，右半边 b 的灰度图。 */
function split(a: number, b: number): Float32Array {
  const data = Uint8Array.from({ length: WIDTH * WIDTH * 3 }, (_, i) =>
    Math.floor(i / 3) % WIDTH < WIDTH / 2 ? a : b,
  );
  return toLab({ data, width: WIDTH, height: WIDTH });
}

describe('图像对比', () => {
  it('白是 L=100，黑是 0，灰没有色彩', () => {
    expect(linearToLab(1, 1, 1)[0]).toBeCloseTo(100, 1);
    expect(linearToLab(0, 0, 0)).toEqual([0, 0, 0]);
    expect(Math.hypot(...averageLab(split(128, 128)).slice(1))).toBeLessThan(0.1);
  });

  it('同一张图色差为 0、相似度为 1，内容相反时相似度大降', () => {
    const image = split(20, 200);
    expect(Math.max(...colorDifference(image, image))).toBe(0);
    expect(structuralSimilarity(image, image, WIDTH)).toBeCloseTo(1);
    expect(structuralSimilarity(image, split(200, 20), WIDTH)).toBeLessThan(0.5);
  });

  it('按 uv 取到对应位置的颜色，画面边缘也不越界', () => {
    const image = split(0, 255);
    expect(sampleLab(image, WIDTH, [0, 0])[0]).toBeCloseTo(0);
    expect(sampleLab(image, WIDTH, [1, 1])[0]).toBeCloseTo(100, 1);
  });
});

it('大块平均抹掉细纹理，只留明暗', () => {
  const stripes = Uint8Array.from({ length: WIDTH * WIDTH * 3 }, (_, i) =>
    Math.floor(i / 3) % 2 === 0 ? 0 : 255,
  );
  const blocks = blockAverages(toLab({ data: stripes, width: WIDTH, height: WIDTH }), WIDTH, 16);
  expect(blocks).toHaveLength(4 * 3);
  for (let i = 0; i < blocks.length; i += 3) expect(blocks[i]).toBeCloseTo(50, 0);
});

describe('和上次记录比', () => {
  const before = { colorDifference: 12, blockDifference: 9, similarity: 0.5 };

  it('色差变小是好，相似度变小是坏，差一点点算没变', () => {
    const after = { colorDifference: 10, blockDifference: 9.1, similarity: 0.4 };
    expect(judge(after, before).map(({ trend }) => trend)).toEqual(['better', 'same', 'worse']);
  });

  it('没有记录时只给分数，不说好坏', () => {
    expect(judge(before, undefined).every(({ change, trend }) => change === '' && trend === 'same')).toBe(
      true,
    );
  });
});

describe('parseSamples', () => {
  const notes = [
    '### 01 停雨',
    '| 部位 | 颜色 | 取样点（像素） |',
    '| :-- | :-- | :-- |',
    '| 穹顶铜，背光 | `#554036` | 272, 765 |',
    '### 02 暴雨',
    '| 天空 | `#515F63` | 1000, 80 |',
  ].join('\n');

  it('只取指定一节的表格，像素换成 0–1', () => {
    expect(parseSamples(notes, '01')).toEqual([{ label: '穹顶铜，背光', uv: [0.1, 0.5], color: '#554036' }]);
  });

  it('没有这一节就报错', () => {
    expect(() => parseSamples(notes, '09')).toThrow('没有第 09 节');
  });
});
