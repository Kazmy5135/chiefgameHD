import type { ContentLibrary, ModelAsset, ModelGenerator } from '#engine';
import { z } from 'zod';
import { blockoutSchema } from '../blockout/blockoutSchema.ts';
import { buildBlockout } from '../blockout/buildBlockout.ts';

/** 方块骨架里的材质名 → 材质库里的哪一份。 */
const MATERIALS: Readonly<Record<string, string>> = {
  iron: 'materials/iron_cast',
  rust: 'materials/corrugated_iron',
  copper: 'materials/copper_aged',
  brass: 'materials/brass_worn',
  wood: 'materials/wood_post',
  flesh: 'materials/wet_flesh',
  seam: 'materials/flesh_sac',
  horn: 'materials/keratin',
  pale: 'materials/ivory_tooth',
  glow: 'materials/amber_eye',
};

const params = z.strictObject({
  /** 方块骨架的配置，如 `creatures/old_boiler/blockout`。 */
  config: z.string(),
});

/** 模型生成器：正式模型没到之前，用方块骨架站位。 */
export function blockoutGenerator(content: ContentLibrary): ModelGenerator<typeof params> {
  return {
    params,
    build: ({ config }) => withLibraryMaterials(buildBlockout(content.load(config, blockoutSchema))),
  };
}

function withLibraryMaterials(model: ModelAsset): ModelAsset {
  const nodes = model.nodes.map((node) => ({
    ...node,
    primitives: node.primitives.map((primitive) => {
      const material = MATERIALS[primitive.material];
      if (!material) throw new Error(`${model.name} 的材质 ${primitive.material} 没有对应的材质配置`);
      return { ...primitive, material };
    }),
  }));
  return { ...model, nodes };
}
