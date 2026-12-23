import {
  type ContentLibrary,
  type Entity,
  Model,
  type ModelAsset,
  ModelInstance,
  Parent,
  type World,
} from '#engine';
import { fitSkeleton, mapModel, modelMapSchema, Retarget } from '../../creatures/kit.ts';
import { hunterBlockout, type HunterDefinition, loadHunter } from '../definition.ts';

export interface Outfit {
  readonly definition: HunterDefinition;
  readonly retargets: ReadonlyMap<ModelAsset, Retarget>;
}

/** 身上穿的模型：自己的和直接挂在下面的；挂在骨头上的武器、货物不算。还没载完就是 undefined。 */
export function wornModels(
  world: World,
  entity: Entity,
  isHung: (part: Entity) => boolean,
): ModelAsset[] | undefined {
  const children = [...world.query(Parent)].flatMap(([child, parent]) => (parent === entity ? [child] : []));
  const wearing = [entity, ...children].filter((part) => world.get(part, Model) && !isHung(part));
  const assets = wearing.map((part) => world.get(part, ModelInstance)?.asset);
  return assets.every((asset) => asset !== undefined) ? assets : undefined;
}

/** 骨架长短照模型调好，再给每件模型配一份对照。骨头不同名的，对照表放在总表旁边的 models/ 下。 */
export function dress(content: ContentLibrary, path: string, models: readonly ModelAsset[]): Outfit {
  const reference = hunterBlockout(content, path);
  const { rig } = loadHunter(content, path, reference);
  const maps = content
    .list(path.replace(/[^/]+$/, 'models/'))
    .map((file) => content.load(file, modelMapSchema));
  const nodes = models.map((model) =>
    mapModel(
      rig,
      model,
      maps.find(({ gltf }) => gltf === model.name),
    ),
  );
  const definition = loadHunter(content, path, fitSkeleton(reference, rig, nodes.flat()));
  const retargets = models.map(
    (model, i) => [model, new Retarget(model, nodes[i], definition.rig.skeleton)] as const,
  );
  return { definition, retargets: new Map(retargets) };
}
