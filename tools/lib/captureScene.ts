import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright-core';
import type { GpuJob } from './gpuLock.ts';
import { captureShot, requireHardwareAdapter, requireNoErrors, withScenePageInTurns } from './page.ts';
import { sceneShots } from './sceneShots.ts';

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
  readonly job?: GpuJob;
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
export async function captureScene(options: CaptureOptions): Promise<string[]> {
  const { scene, quality, seed, models, weatherTime, out, job = 'shot' } = options;
  const [width, height] = options.size.split('x').map(Number);
  const shots = options.shots ?? Object.keys(sceneShots(scene));
  await mkdir(out, { recursive: true });
  const files: string[] = [];
  const capture = async (page: Page, shot: string): Promise<void> => {
    if (files.length === 0) console.log(`显卡：${await requireHardwareAdapter(page)}`);
    const image = await captureShot(page, { shot, weatherTime, width, height });
    const file = shotFile(out, { scene, shot, quality, weatherTime });
    await writeFile(file, image);
    await requireNoErrors(page);
    console.log(file);
    files.push(file);
  };
  // capture 档一张要累积上百帧，几张连着占太久，中间让检查插进来
  await withScenePageInTurns({ scene, quality, seed, models }, shots, capture, job);
  return files;
}
