import { camerasConfig, sceneConfig, type CameraShot } from '../../src/engine/scene/sceneConfig.ts';
import { readContent } from './content.ts';

/** 场景的全部机位，不用打开浏览器就知道。 */
export function sceneShots(scene: string): Readonly<Record<string, CameraShot>> {
  const content = readContent();
  return content.load(content.load(`scenes/${scene}`, sceneConfig).cameras, camerasConfig).shots;
}
