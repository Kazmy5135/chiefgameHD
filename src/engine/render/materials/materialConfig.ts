import { z } from 'zod';
import { color } from '../../content/values.ts';

/** content/materials/*.json 的格式。glTF 自带的材质也转成它。 */
export const materialConfig = z.strictObject({
  model: z.string().default('standard'),
  /** 只写和模型默认值不同的；颜色可以写 `#rrggbb`。 */
  params: z.record(z.string(), z.union([z.number(), color, z.array(z.number())])).default({}),
  /** 贴图变量名 → public/assets/ 下的路径。 */
  textures: z.record(z.string(), z.string()).default({}),
  defines: z.record(z.string(), z.union([z.number(), z.boolean()])).default({}),
  /** mask 按 opacity 0.5 镂空，blend 半透明。 */
  alphaMode: z.enum(['opaque', 'mask', 'blend']).default('opaque'),
  doubleSided: z.boolean().default(false),
  /** 光追命中时用的平均值，省得跑完整材质。 */
  average: z
    .strictObject({ albedo: color.default([0.5, 0.5, 0.5]), emissive: color.default([0, 0, 0]) })
    .default({ albedo: [0.5, 0.5, 0.5], emissive: [0, 0, 0] }),
});

export interface MaterialConfig extends Omit<z.output<typeof materialConfig>, 'textures'> {
  /** 路径，或模型文件里内嵌的图片。 */
  readonly textures: Readonly<Record<string, string | Blob>>;
}
