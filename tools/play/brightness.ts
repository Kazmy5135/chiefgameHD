import sharp from 'sharp';

/** 三个通道都到这么亮，就算过曝，0–255。 */
const WHITE = 245;
/** 过曝的像素超过这么多就算整屏白。正常试玩的 126 张截图最多 0.05%，白屏那次的 4 张最少 35%。 */
const LARGEST_WHITE_SHARE = 0.1;
/** 三个通道都没到这么亮，就算黑，0–255。 */
const BLACK = 40;
/** 黑的像素超过这么多就算盖了黑幕。正常试玩的 73 张截图最多 77%，「倒了」没收起来的 14 张最少 85%。 */
const LARGEST_BLACK_SHARE = 0.82;
/** 缩小了再数，够准也够快。 */
const SAMPLE_WIDTH = 480;

/** 是整屏白就说明白了多少，不是就返回 undefined。 */
export async function describeWhiteout(image: Buffer): Promise<string | undefined> {
  const share = await shareOf(image, (...rgb) => Math.min(...rgb) >= WHITE);
  return share > LARGEST_WHITE_SHARE ? `画面 ${percent(share)} 过曝` : undefined;
}

/** 是盖了黑幕就说明黑了多少，不是就返回 undefined。人倒下时本来就该盖着。 */
export async function describeBlackout(image: Buffer): Promise<string | undefined> {
  const share = await shareOf(image, (...rgb) => Math.max(...rgb) < BLACK);
  return share > LARGEST_BLACK_SHARE ? `画面 ${percent(share)} 是黑的` : undefined;
}

async function shareOf(
  image: Buffer,
  matches: (red: number, green: number, blue: number) => boolean,
): Promise<number> {
  const pixels = await sharp(image).removeAlpha().resize(SAMPLE_WIDTH).raw().toBuffer();
  let count = 0;
  for (let i = 0; i < pixels.length; i += 3) if (matches(pixels[i], pixels[i + 1], pixels[i + 2])) count++;
  return count / (pixels.length / 3);
}

function percent(share: number): string {
  return `${(share * 100).toFixed(0)}%`;
}
