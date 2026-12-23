import { sceneConfig, type ContentLibrary } from '#engine';

/** 场景给人看的名字；没起名的用它的代号。 */
export function titleOf(content: ContentLibrary, scene: string): string {
  return content.load(`scenes/${scene}`, sceneConfig).title ?? scene;
}
