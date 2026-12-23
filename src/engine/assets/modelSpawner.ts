import type { System } from '../ecs/systems.ts';
import type { Entity, World } from '../ecs/world.ts';
import { computeGlobals, createRestPose } from '../animation/pose.ts';
import type { MaterialLibrary, Material } from '../render/materials/materialLibrary.ts';
import type { LodGroup } from '../render/lod.ts';
import type { RenderPrimitive, SkinPalette } from '../render/renderPrimitive.ts';
import { releaseSkins, type MeshUploader } from '../render/meshBuffers.ts';
import {
  Model,
  ModelFailure,
  ModelInstance,
  type ModelConfig,
  type ModelInstanceData,
} from '../scene/components.ts';
import { loadOnce } from '../core/loadOnce.ts';
import type { Random } from '../core/random.ts';
import { boundingSphere } from './geometry.ts';
import { parseGlb } from './gltfLoader.ts';
import type { MeshPrimitive, ModelAsset, ModelLod, ModelNode } from './model.ts';
import type { ModelGenerators } from './modelGenerators.ts';

/** 给带 Model 的实体加载模型、材质，挂上 ModelInstance。运行中新造的实体也会自动处理，失败时下一帧抛出。 */
export class ModelSpawner {
  /** 排在动画之前，当帧就绪的模型当帧就能动。 */
  readonly system: System = {
    name: 'assets.models',
    phase: 'animation',
    update: ({ world }) => {
      this.startLoading(world);
      throwFailure(world);
    },
  };
  private readonly generators: ModelGenerators;
  private readonly materials: MaterialLibrary;
  private readonly meshes: MeshUploader;
  private readonly random: Random;
  private readonly baseUrl: string;
  private readonly prepareMaterial: (material: Material) => Promise<unknown>;
  private readonly assets = new Map<string, Promise<ModelAsset>>();
  /** 扫一遍全部顶点才算得出，同一个模型只算一次。 */
  private readonly bounds = new WeakMap<ModelNode, Float32Array>();
  /** 正在加载的，不会抛错：失败记在实体上。 */
  private readonly pending = new Map<Entity, Promise<void>>();

  constructor(services: {
    generators: ModelGenerators;
    materials: MaterialLibrary;
    meshes: MeshUploader;
    random: Random;
    baseUrl: string;
    /** 编好画这个材质要的管线。 */
    prepareMaterial: (material: Material) => Promise<unknown>;
  }) {
    this.generators = services.generators;
    this.materials = services.materials;
    this.meshes = services.meshes;
    this.random = services.random;
    this.baseUrl = services.baseUrl;
    this.prepareMaterial = services.prepareMaterial;
  }

  /** 场景里现有的模型全部就绪后完成；有一个失败就抛出。 */
  async loadAll(world: World): Promise<void> {
    this.startLoading(world);
    await this.settle();
    throwFailure(world);
  }

  /** 等正在加载的都有结果，成不成都行。 */
  async settle(): Promise<void> {
    await Promise.all(this.pending.values());
  }

  private startLoading(world: World): void {
    for (const [entity, model] of world.query(Model)) {
      if (world.get(entity, ModelInstance) || world.get(entity, ModelFailure)) continue;
      if (this.pending.has(entity)) continue;
      const loading = this.load(world, entity, model).finally(() => this.pending.delete(entity));
      this.pending.set(entity, loading);
    }
  }

  private async load(world: World, entity: Entity, model: ModelConfig): Promise<void> {
    try {
      const instance = await this.instantiate(model, this.random.next());
      // 加载途中实体可能已经没了
      if (world.entities.has(entity)) world.set(entity, ModelInstance, instance);
      else releaseSkins(instance);
    } catch (error) {
      if (world.entities.has(entity)) world.set(entity, ModelFailure, toError(error));
    }
  }

  private async instantiate(model: ModelConfig, seed: number): Promise<ModelInstanceData> {
    const asset = await this.loadAsset(model);
    const names = [
      ...new Set(asset.nodes.flatMap(levelsOf).flatMap((l) => l.primitives.map((p) => p.material))),
    ];
    const unknown = Object.keys(model.materials).filter((name) => !names.includes(name));
    if (unknown.length > 0) {
      throw new Error(`模型 ${asset.name} 没有材质 ${unknown.join('、')}，它有：${names.join('、')}`);
    }
    const loaded = await Promise.all(names.map((name) => this.loadMaterial(asset, model, name)));
    // 管线也好了才算就绪，第一次出现时不会顿一下
    await Promise.all(loaded.map(this.prepareMaterial));
    const materials = new Map(names.map((name, i) => [name, loaded[i]]));

    const pose = createRestPose(asset);
    const globals = new Float32Array(asset.nodes.length * 16);
    computeGlobals(asset, pose, globals);
    const palettes = asset.skins.map(({ joints }, skin) => this.meshes.createPalette(skin, joints.length));
    const lodGroups = this.lodGroupsOf(asset, materials, palettes, model);
    return {
      asset,
      pose,
      restPose: createRestPose(asset),
      globals,
      previousGlobals: globals.slice(),
      motion: 'new',
      primitives: lodGroups.flatMap(({ levels: [finest] }) => finest.primitives),
      lodGroups,
      palettes,
      seed,
    };
  }

  private loadAsset({ gltf, generator, params }: ModelConfig): Promise<ModelAsset> {
    const key = gltf ?? `${generator}:${JSON.stringify(params)}`;
    return loadOnce(this.assets, key, async () =>
      gltf ? this.fetchGlb(gltf) : this.generators.build(generator!, params),
    );
  }

  private async fetchGlb(path: string): Promise<ModelAsset> {
    const response = await fetch(`${this.baseUrl}${path}`);
    if (!response.ok) throw new Error(`模型 ${path} 读取失败：${response.status}`);
    return parseGlb(new Uint8Array(await response.arrayBuffer()), path);
  }

  private loadMaterial(asset: ModelAsset, model: ModelConfig, name: string): Promise<Material> {
    const path = model.materials[name] ?? libraryPath(name);
    if (path) return this.materials.load(path, asset.baked?.get(name));
    const embedded = asset.materials.get(name);
    if (!embedded) throw new Error(`模型 ${asset.name} 的材质 ${name} 没有指定配置`);
    return this.materials.fromConfig(embedded, `${asset.name}/${name}`);
  }

  private lodGroupsOf(
    asset: ModelAsset,
    materials: ReadonlyMap<string, Material>,
    palettes: readonly SkinPalette[],
    { castShadow }: ModelConfig,
  ): LodGroup[] {
    return asset.nodes.flatMap((node, index) => {
      const levels = levelsOf(node);
      const place = (primitive: MeshPrimitive): RenderPrimitive => {
        const mesh = this.meshes.upload(primitive);
        const palette = mesh.skin && node.skin !== undefined ? palettes[node.skin] : undefined;
        return {
          mesh,
          node: index,
          castShadow,
          material: materials.get(primitive.material)!,
          skinned: palette && this.meshes.createSkinned(mesh, palette),
        };
      };
      const meshes = levels.flatMap(({ primitives }) => primitives);
      if (meshes.length === 0) return [];
      return {
        node: index,
        bounds: this.boundsOf(node, meshes),
        levels: levels.map(({ error, primitives }) => ({ error, primitives: primitives.map(place) })),
        current: 0,
      };
    });
  }

  private boundsOf(node: ModelNode, meshes: readonly MeshPrimitive[]): Float32Array {
    let bounds = this.bounds.get(node);
    if (!bounds) {
      bounds = boundingSphere(meshes.map(({ positions }) => positions));
      this.bounds.set(node, bounds);
    }
    return bounds;
  }
}

function throwFailure(world: World): void {
  for (const [, error] of world.query(ModelFailure)) throw error;
}

function toError(thrown: unknown): Error {
  return thrown instanceof Error ? thrown : new Error(String(thrown));
}

/** 由细到粗，第一个就是节点自己的网格。 */
function levelsOf({ primitives, lods = [] }: ModelNode): ModelLod[] {
  return [{ error: 0, primitives }, ...lods];
}

/** 模型里直接写材质库的名字就不用在场景里再映射。`#` 后面只用来区分同一材质的几套图集。 */
function libraryPath(name: string): string | undefined {
  return name.startsWith('materials/') ? name.split('#')[0] : undefined;
}
