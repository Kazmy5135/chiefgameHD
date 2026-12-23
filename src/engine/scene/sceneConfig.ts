import { z } from 'zod';
import { color, triple } from '../content/values.ts';
import { levelsConfig } from './levels.ts';

type ComponentData = Record<string, Record<string, unknown>>;

/** 一个实体，或引用一个预制体再覆盖部分组件。 */
export interface EntityConfig {
  readonly name?: string;
  readonly prefab?: string;
  readonly components: ComponentData;
  readonly children: readonly EntityConfig[];
}

const components = z.record(z.string(), z.record(z.string(), z.unknown())).default({});

export const entityConfig: z.ZodType<EntityConfig> = z.lazy(() =>
  z.strictObject({
    name: z.string().optional(),
    prefab: z.string().optional(),
    components,
    children: z.array(entityConfig).default([]),
  }),
);

export const sceneConfig = z.strictObject({
  /** 给人看的名字；只给工具用的场景可以不写。 */
  title: z.string().optional(),
  weather: z.string(),
  look: z.string(),
  cameras: z.string(),
  levels: levelsConfig,
  entities: z.array(entityConfig),
});

const cameraShot = z.strictObject({
  /** 给人看的名字；不写就显示它的代号。 */
  label: z.string().optional(),
  position: triple,
  target: triple,
  /** 竖直视场角，度。 */
  fovY: z.number().positive(),
  /** 在天气曝光之上再加几档，正数更亮。 */
  exposureOffset: z.number().default(0),
  /** 默认的天气时刻，秒；命令行没指定时用。 */
  weatherTime: z.number().default(0),
  /** 对应的效果图文件名。 */
  concept: z.string().optional(),
  /** 效果图上量好的颜色，对比工具逐点算色差。uv 从左上角算起，0–1。 */
  samples: z
    .array(z.strictObject({ label: z.string(), uv: z.tuple([z.number(), z.number()]), color }))
    .default([]),
});
export type CameraShot = z.output<typeof cameraShot>;

export const camerasConfig = z.strictObject({
  default: z.string(),
  shots: z.record(z.string(), cameraShot),
});
