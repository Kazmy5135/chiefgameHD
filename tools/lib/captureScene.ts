import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { captureShot, requireHardwareAdapter, requireNoErrors, withScenePage } from './page.ts';

export interface CaptureOptions {
  readonly scene: string;
  readonly quality: string;
  readonly seed: number;
  /** 用哪一套模型；省略时用配置里写的。 */
  readonly models?: string;
  /** 省略时截全部机位。 */
  readonly shots?: readonly string[];
  /** 省略时用机位自己的时刻。 */
  readonly weatherTime?: number;
  /** 宽x高，像素。 */
  readonly size: string;
  readonly out: string;
}

/** 某个机位的截图存在哪；截图和对比两边都靠它找文件。 */
export function shotFile(
  out: string,
  {
    scene,
    shot,
    quality,
    weatherTime,
  }: { scene: string; shot: string; quality: string; weatherTime?: number },
): string {
  const moment = weatherTime === undefined ? '' : `_t${weatherTime}`;
  return path.join(out, `${scene}_${shot}${moment}_${quality}.png`);
}

/** 截一个场景的若干机位，存成 PNG，返回文件路径。显卡报错就抛出。 */
export function captureScene(options: CaptureOptions): Promise<string[]> {
  const { scene, quality, seed, models, weatherTime, out } = options;
  const [width, height] = options.size.split('x').map(Number);
  return withScenePage({ scene, quality, seed, models }, async (page) => {
    console.log(`显卡：${await requireHardwareAdapter(page)}`);
    const shots = options.shots ?? (await page.evaluate(() => window.automation!.shots));
    await mkdir(out, { recursive: true });
    const files: string[] = [];
    for (const shot of shots) {
      const image = await captureShot(page, { shot, weatherTime, width, height });
      const file = shotFile(out, { scene, shot, quality, weatherTime });
      await writeFile(file, image);
      console.log(file);
      files.push(file);
    }
    await requireNoErrors(page);
    return files;
  });
}
