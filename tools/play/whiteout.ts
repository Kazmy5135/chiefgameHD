import { setTimeout as sleep } from 'node:timers/promises';
import type { Page } from 'playwright-core';
import sharp from 'sharp';

/** 三个通道都到这么亮，就算过曝，0–255。 */
const WHITE = 245;
/** 过曝的像素超过这么多就算整屏白。正常试玩的 126 张截图最多 0.05%，白屏那次的 4 张最少 35%。 */
const LARGEST_WHITE_SHARE = 0.1;
/** 缩小了再数，够准也够快。 */
const SAMPLE_WIDTH = 480;

/** 一张截图里过曝的像素占多少，0–1。 */
export async function whiteShare(image: Buffer): Promise<number> {
  const pixels = await sharp(image).removeAlpha().resize(SAMPLE_WIDTH).raw().toBuffer();
  let white = 0;
  for (let i = 0; i < pixels.length; i += 3) {
    if (Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) >= WHITE) white++;
  }
  return white / (pixels.length / 3);
}

/** 是整屏白就说明白了多少，不是就返回 undefined。 */
export async function describeWhiteout(image: Buffer): Promise<string | undefined> {
  const share = await whiteShare(image);
  return share > LARGEST_WHITE_SHARE ? `画面 ${(share * 100).toFixed(0)}% 过曝` : undefined;
}

export interface Whiteout {
  readonly image: Buffer;
  readonly problem: string;
}

/** 试玩这段时间里每隔几秒看一眼，返回第一次整屏白；一直正常就返回 undefined。 */
export async function watchForWhiteout(
  page: Page,
  seconds: number,
  everySeconds: number,
): Promise<Whiteout | undefined> {
  for (let at = everySeconds; at <= seconds; at += everySeconds) {
    await sleep(everySeconds * 1000);
    const image = await page.screenshot();
    const problem = await describeWhiteout(image);
    if (problem) return { image, problem: `玩到约 ${at} 秒：${problem}` };
  }
  return undefined;
}
