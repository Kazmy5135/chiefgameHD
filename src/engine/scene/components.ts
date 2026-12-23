import { mat4, quat, vec3, type Mat4 } from 'wgpu-matrix';
import { z } from 'zod';
import type { ModelAsset } from '../assets/model.ts';
import { color, rotation, triple } from '../content/values.ts';
import { defineComponent, defineRuntimeComponent, type Entity } from '../ecs/world.ts';
import type { Pose } from '../animation/pose.ts';
import type { LodGroup } from '../render/lod.ts';
import { releaseSkins } from '../render/meshBuffers.ts';
import type { RenderPrimitive, SkinPalette } from '../render/renderPrimitive.ts';
import type { Motion } from './motion.ts';

/** 相对父实体的位置、旋转、缩放。 */
export const Transform = defineComponent(
  'Transform',
  z.strictObject({
    position: triple.default([0, 0, 0]).transform((value) => vec3.create(...value)),
    rotation: rotation.default(() => quat.identity()),
    scale: z
      .union([triple, z.number().transform((s): [number, number, number] => [s, s, s])])
      .default([1, 1, 1])
      .transform((value) => vec3.create(...value)),
  }),
);

/** 画一个模型。gltf 和 generator 二选一；materials 把模型里的材质名换成配置里的材质。 */
export const Model = defineComponent(
  'Model',
  z
    .strictObject({
      gltf: z.string().optional(),
      generator: z.string().optional(),
      params: z.record(z.string(), z.unknown()).default({}),
      materials: z.record(z.string(), z.string()).default({}),
      castShadow: z.boolean().default(true),
    })
    .refine(({ gltf, generator }) => (gltf === undefined) !== (generator === undefined), {
      message: 'gltf 和 generator 要写且只写一个',
    }),
);

export type ModelConfig = z.output<typeof Model.schema>;

/** 播放模型自带的动画。换 clip 会用 fade 秒过渡。 */
export const Animator = defineComponent(
  'Animator',
  z.strictObject({
    clip: z.string(),
    speed: z.number().default(1),
    loop: z.boolean().default(true),
    fade: z.number().min(0).default(0.2),
    /** 当前动作播到第几秒；换动作时自动归零。 */
    time: z.number().default(0),
  }),
);

const lightBase = {
  color: color.default([1, 1, 1]),
  /** 坎德拉。 */
  intensity: z.number().min(0),
  /** 照到多远，米。越小越省。 */
  range: z.number().positive().default(12),
  /** 发光体半径，米；影响高光大小和阴影软硬。 */
  radius: z.number().min(0).default(0.05),
  /** 高光留几成。灯罩、炉口本身看得见时设 0：反射里已经有它，再打一次高光就重了。 */
  specular: z.number().min(0).max(1).default(1),
  castShadow: z.boolean().default(false),
  /** 火苗跳动的幅度，0 不跳。 */
  flicker: z.number().min(0).max(1).default(0),
};

/** 局部灯，朝实体的 -Y 照（聚光和面光）。 */
export const Light = defineComponent(
  'Light',
  z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('point'), ...lightBase }),
    z.strictObject({
      kind: z.literal('spot'),
      ...lightBase,
      /** 光锥的半角，度：inner 以内全亮，outer 以外全黑。 */
      innerAngle: z.number().default(25),
      outerAngle: z.number().default(40),
    }),
    z.strictObject({ kind: z.literal('rect'), ...lightBase, size: z.tuple([z.number(), z.number()]) }),
  ]),
);

export type LightConfig = z.output<typeof Light.schema>;

/** 能躲雨的盒子范围，中心在实体原点。给玩法用，不影响画面；用 `isSheltered` 查。 */
export const Shelter = defineComponent('Shelter', z.strictObject({ size: triple }));

/** 能站的盒子，中心在实体原点，站在它朝上的那一面。斜着放就是坡道；用 `findGround` 查。 */
export const Walkable = defineComponent('Walkable', z.strictObject({ size: triple }));

/** 走不进去的盒子：柱子、墙、木桶、锅炉腿。中心在实体原点，用 `isSolid` 查。 */
export const Solid = defineComponent('Solid', z.strictObject({ size: triple }));

/**
 * 怪物能待的位置：墙上的钉眼、管口、挂灯的梁。只是标记，不影响画面，由怪物行为读取。
 * 一个实体可以是一处，也可以是绕自己 +Y 均匀排的一圈；第一处在 +X，往 +Z 数，要错开就转实体。
 */
export const Slot = defineComponent(
  'Slot',
  z.strictObject({
    /** 给谁用，名字随便起，和怪物配置里要找的 kind 一致就行。 */
    kind: z.string(),
    count: z.number().int().positive().default(1),
    /** 一圈的半径，米。只有一处时为 0。 */
    radius: z.number().min(0).default(0),
    /** 一圈里不能用的是第几处，从 0 数。 */
    skip: z.array(z.number().int().min(0)).default([]),
    /** 离开表面的方向：沿实体 +Y、-Y，或从圆心往外、往里。 */
    facing: z.enum(['up', 'down', 'out', 'in']).default('up'),
  }),
);

/** 跟着父实体模型里的某个节点（骨骼）走，Transform 变成相对那个节点。 */
export const Attachment = defineComponent('Attachment', z.strictObject({ node: z.string() }));

/** 逐实例的四个材质参数，着色器里是 `input.instanceParams`；每个数的含义由材质模型定。 */
export const InstanceParams = defineComponent(
  'InstanceParams',
  z.strictObject({ values: z.tuple([z.number(), z.number(), z.number(), z.number()]) }),
);

/**
 * 挡镜头时整件淡掉的东西。`hunter`：扛着、抱着的大件，镜头被墙顶到人跟前时淡掉；
 * `lens`：挂着的灯这样镜头钻得进去的小件，镜头贴近它时淡掉。
 */
export const YieldsView = defineComponent(
  'YieldsView',
  z.strictObject({ to: z.enum(['hunter', 'lens']).default('hunter') }),
);

/** 喷特效，沿实体自己的 +Y。样子由 content/effects/ 定，由 vfx 插件画。 */
export const Emitter = defineComponent(
  'Emitter',
  z.strictObject({
    effect: z.string(),
    /** 发射量的倍数，可以逐帧改；0 是停。 */
    rate: z.number().min(0).default(1),
    /** 由假变真时从头开始。 */
    active: z.boolean().default(true),
  }),
);

/** 引擎自带、能写进配置的组件。 */
export const SCENE_COMPONENTS = [
  Transform,
  Model,
  Animator,
  Light,
  Shelter,
  Walkable,
  Solid,
  Slot,
  Attachment,
  InstanceParams,
  YieldsView,
  Emitter,
] as const;

export const Name = defineRuntimeComponent<string>('Name');
export const Parent = defineRuntimeComponent<Entity>('Parent');

export interface WorldMatrixData {
  readonly current: Mat4;
  readonly previous: Mat4;
  motion: Motion;
}

/** 世界矩阵，由变换系统每帧更新。 */
export const WorldMatrix = defineRuntimeComponent<WorldMatrixData>('WorldMatrix');

export function createWorldMatrix(): WorldMatrixData {
  return { current: mat4.identity(), previous: mat4.identity(), motion: 'new' };
}

/** 在固定步里移动的实体加上它，画面会在两步之间插值。 */
export const Interpolated = defineRuntimeComponent<{ position: Float32Array; rotation: Float32Array }>(
  'Interpolated',
);

/**
 * Model 加载后的运行时数据。每帧 animation 阶段先把 pose 恢复成静止姿势再叠动画，
 * procedural 阶段的系统在此之上修改；上一帧的修改不会留下来。
 */
export interface ModelInstanceData {
  readonly asset: ModelAsset;
  readonly pose: Pose;
  readonly restPose: Pose;
  /** 各节点在模型空间的矩阵，由 pose 算出，每个 16 个数。 */
  readonly globals: Float32Array;
  readonly previousGlobals: Float32Array;
  /** 节点动没动过，不含实体自己的移动。 */
  motion: Motion;
  /** 最细一级的全部图元，按节点、图元的顺序排，和 asset 里的一一对应。 */
  readonly primitives: readonly RenderPrimitive[];
  /** 每个带网格的节点一组；这一帧画哪级由渲染器选。 */
  readonly lodGroups: readonly LodGroup[];
  /** 和 asset.skins 一一对应。 */
  readonly palettes: readonly SkinPalette[];
  /** 0–1，每个实例不同，材质用它错开花纹。 */
  readonly seed: number;
}

export const ModelInstance = defineRuntimeComponent<ModelInstanceData>('ModelInstance', releaseSkins);

/** 模型没加载成，记着原因，不再每帧重试；换场景时跟着实体一起清掉。 */
export const ModelFailure = defineRuntimeComponent<Error>('ModelFailure');
