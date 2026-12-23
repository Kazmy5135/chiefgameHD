import path from 'node:path';
import { camerasConfig, sceneConfig, type CameraShot } from '../../src/engine/scene/sceneConfig.ts';
import { conceptDirectory } from './concept.ts';
import { readContent } from './content.ts';

export interface ConceptShot {
  readonly name: string;
  readonly conceptFile: string;
  readonly samples: CameraShot['samples'];
}

/** 场景里带效果图的机位；给了 only 就只留那一个。 */
export function conceptShots(scene: string, only?: string): ConceptShot[] {
  const content = readContent();
  const { shots } = content.load(content.load(`scenes/${scene}`, sceneConfig).cameras, camerasConfig);
  const wanted = Object.entries(shots).flatMap(([name, { concept, samples }]) =>
    concept === undefined || (only !== undefined && name !== only)
      ? []
      : [{ name, conceptFile: path.join(conceptDirectory(), concept), samples }],
  );
  if (wanted.length === 0) throw new Error(`场景 ${scene} 没有带效果图的机位 ${only ?? ''}`);
  return wanted;
}
