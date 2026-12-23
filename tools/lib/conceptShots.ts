import path from 'node:path';
import type { CameraShot } from '../../src/engine/scene/sceneConfig.ts';
import { conceptDirectory } from './concept.ts';
import { sceneShots } from './sceneShots.ts';

export interface ConceptShot {
  readonly name: string;
  readonly conceptFile: string;
  readonly samples: CameraShot['samples'];
}

/** 场景里带效果图的机位；only 是用逗号隔开的机位名，省略就是全部。 */
export function conceptShots(scene: string, only?: string): ConceptShot[] {
  const names = only?.split(',');
  const wanted = Object.entries(sceneShots(scene)).flatMap(([name, { concept, samples }]) =>
    concept === undefined || (names && !names.includes(name))
      ? []
      : [{ name, conceptFile: path.join(conceptDirectory(), concept), samples }],
  );
  if (wanted.length === 0) throw new Error(`场景 ${scene} 没有带效果图的机位 ${only ?? ''}`);
  return wanted;
}
