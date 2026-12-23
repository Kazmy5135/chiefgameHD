import {
  type ContentLibrary,
  type Entity,
  Model,
  type ModelAsset,
  ModelInstance,
  Parent,
  type World,
} from '#engine';
import { blockoutSchema } from '../blockout/blockoutSchema.ts';
import { buildBlockout } from '../blockout/buildBlockout.ts';
import { type CreatureDefinition, loadDefinition } from '../creature/definition.ts';
import { fitSkeleton, type MappedNode, mapModel, type ModelMap, modelMapSchema } from '../rig/modelMap.ts';
import { Retarget } from '../rig/retarget.ts';

/** 一种怪穿上某几件模型以后的样子：长短照模型调过的定义，和每件模型的骨头怎么对。 */
interface BodyPlan {
  readonly definition: CreatureDefinition;
  readonly nodes: ReadonlyMap<ModelAsset, readonly MappedNode[]>;
}

export interface FittedBody {
  readonly definition: CreatureDefinition;
  readonly retargets: ReadonlyMap<ModelAsset, Retarget>;
}

/** 按「哪种怪、穿哪几件模型」备好定义，同样的只算一次。 */
export class BodyPlans {
  private readonly content: ContentLibrary;
  private readonly plans = new Map<string, BodyPlan>();

  constructor(content: ContentLibrary) {
    this.content = content;
  }

  /** 每只怪各要一份：搬姿态时有自己的中间量。 */
  fit(path: string, models: readonly ModelAsset[]): FittedBody {
    const { definition, nodes } = this.plan(path, models);
    const { skeleton } = definition.rig;
    const retargets = [...nodes].map(
      ([model, mapped]) => [model, new Retarget(model, mapped, skeleton)] as const,
    );
    return { definition, retargets: new Map(retargets) };
  }

  private plan(path: string, models: readonly ModelAsset[]): BodyPlan {
    const key = [path, ...models.map(({ name }) => name)].join('|');
    const known = this.plans.get(key);
    if (known) return known;
    const reference = buildBlockout(this.content.load(`${path}/blockout`, blockoutSchema));
    const { rig } = loadDefinition(this.content, path, reference);
    const maps = this.mapsFor(path, models);
    const nodes = new Map(
      models.map((model) => [model, mapModel(rig, model, maps.get(model.name))] as const),
    );
    const fitted = fitSkeleton(reference, rig, [...nodes.values()].flat());
    const plan = { definition: loadDefinition(this.content, path, fitted), nodes };
    this.plans.set(key, plan);
    return plan;
  }

  /** 各件模型的对照表。写了表、却一张都对不上身上的正式模型，多半是路径写错了：不报错骨头会悄悄对歪。 */
  private mapsFor(path: string, models: readonly ModelAsset[]): Map<string, ModelMap> {
    const written = this.content
      .list(`${path}/models/`)
      .map((file) => this.content.load(file, modelMapSchema));
    const formal = models.map(({ name }) => name).filter((name) => name.endsWith('.glb'));
    const maps = new Map(written.filter(({ gltf }) => formal.includes(gltf)).map((map) => [map.gltf, map]));
    if (written.length > 0 && formal.length > 0 && maps.size === 0) {
      const known = written.map(({ gltf }) => gltf).join('、');
      throw new Error(`${path} 穿的是 ${formal.join('、')}，对照表写的是 ${known}，对不上`);
    }
    return maps;
  }
}

/** 怪物身上的模型：自己的，或换模型套装时挂在下面的那几件。还没载完就是 undefined。 */
export function wornModels(world: World, entity: Entity): ModelAsset[] | undefined {
  const children = [...world.query(Parent)].filter(([, parent]) => parent === entity).map(([child]) => child);
  const wearing = [entity, ...children].filter((part) => world.get(part, Model));
  const assets = wearing.map((part) => world.get(part, ModelInstance)?.asset);
  return assets.every((asset) => asset !== undefined) ? assets : undefined;
}
