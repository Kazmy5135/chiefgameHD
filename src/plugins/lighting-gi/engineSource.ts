import { mat4, vec3, type Mat4 } from 'wgpu-matrix';
import type { z } from 'zod';
import {
  Light,
  ModelInstance,
  Parent,
  WorldMatrix,
  type Entity,
  type ModelInstanceData,
  type Triple,
  type World,
} from '#engine';
import type { TraceSource, TracedLight, TracedModel, TracedSurface } from './trace/traceSource.ts';
import { isInWorld } from './trace/worldLimits.ts';

type LightConfig = z.output<typeof Light.schema>;

/** 从引擎的场景里取光追要用的模型和灯。 */
export class EngineSource implements TraceSource {
  private readonly world: World;
  /** 模型实例换了才重算，光追场景靠它认出「没变」。 */
  private readonly surfaces = new WeakMap<ModelInstanceData, TracedModel['surfaces']>();
  /** 节点动过的实例，以后一直按会动处理。 */
  private readonly articulated = new WeakSet<ModelInstanceData>();

  constructor(world: World) {
    this.world = world;
  }

  models(): TracedModel[] {
    const models: TracedModel[] = [];
    for (const [key, instance, { current }] of this.world.query(ModelInstance, WorldMatrix)) {
      const { asset, globals } = instance;
      const pose = this.isArticulated(instance) ? globals : undefined;
      models.push({ key, model: asset, world: current, pose, surfaces: this.surfacesOf(key, instance) });
    }
    // 遍历顺序是模型载入完成的先后，每次不同；共面的地方命中谁取决于顺序，排过序截图才能重现
    return models.sort((a, b) => a.key - b.key);
  }

  lights(): TracedLight[] {
    const lights: TracedLight[] = [];
    for (const [, config, { current }] of this.world.query(Light, WorldMatrix)) {
      // 挂在骨头上的灯跟着骨头算坏了，这一帧就不照
      if (config.intensity > 0 && isInWorld(current)) lights.push(tracedLight(config, current));
    }
    return lights;
  }

  private isArticulated(instance: ModelInstanceData): boolean {
    if (this.articulated.has(instance)) return true;
    const { asset, globals, previousGlobals } = instance;
    const isMoving = asset.skins.length > 0 || asset.clips.size > 0 || differs(globals, previousGlobals);
    if (isMoving) this.articulated.add(instance);
    return isMoving;
  }

  private surfacesOf(entity: Entity, instance: ModelInstanceData): TracedModel['surfaces'] {
    let surfaces = this.surfaces.get(instance);
    if (!surfaces) {
      surfaces = tracedSurfaces(instance, this.hasOwnLight(entity));
      this.surfaces.set(instance, surfaces);
    }
    return surfaces;
  }

  /**
   * 灯罩、灯芯发的光已经由旁边的 Light 照出去了。认法：灯挂在这个模型上，
   * 或者和它同属一个没有模型的父实体（灯的预制体就是这么搭的）。
   */
  private hasOwnLight(entity: Entity): boolean {
    const { world } = this;
    const parent = world.get(entity, Parent);
    const isGroup = parent !== undefined && !world.get(parent, ModelInstance);
    for (const [light] of world.query(Light)) {
      if (light === entity) return true;
      const holder = world.get(light, Parent);
      if (holder !== undefined && (holder === entity || (isGroup && holder === parent))) return true;
    }
    return false;
  }
}

/** ModelInstance.primitives 按节点、图元的顺序排，和 asset 里的一一对应。 */
function tracedSurfaces(
  { asset, primitives }: ModelInstanceData,
  isLit: boolean,
): Map<string, TracedSurface> {
  const names = asset.nodes.flatMap((node) => node.primitives.map(({ material }) => material));
  const surfaces = new Map<string, TracedSurface>();
  names.forEach((name, index) => {
    const { alphaMode, average } = primitives[index].material.config;
    if (alphaMode !== 'blend') surfaces.set(name, { ...average, emissiveIsLit: isLit });
  });
  return surfaces;
}

function tracedLight(config: LightConfig, world: Mat4): TracedLight {
  // 间接光不跟着火苗闪，取平均亮度，免得探针和历史追着跳
  const steady = config.intensity * (1 - config.flicker / 2);
  const light = {
    kind: config.kind,
    position: mat4.getTranslation(world),
    direction: vec3.normalize(vec3.negate(mat4.getAxis(world, 1))),
    intensity: config.color.map((channel) => channel * steady) as unknown as Triple,
    range: config.range,
  };
  return config.kind === 'spot'
    ? { ...light, cone: [radians(config.innerAngle), radians(config.outerAngle)] }
    : light;
}

/** 每帧每个静止的模型都要比一遍，所以不用带回调的写法。 */
function differs(a: Float32Array, b: Float32Array): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return true;
  return false;
}

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}
