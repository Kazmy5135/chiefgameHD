import { z } from 'zod';

/** content/model_sets/current.json：正在用哪一套模型。 */
const selection = z.strictObject({ use: z.string() });

/** 一套模型：场景和预制体里写的模型，各换成哪个文件。没列的照旧用原来的。 */
export const modelSet = z.strictObject({
  note: z.string(),
  models: z.record(
    z.string(),
    z.strictObject({
      gltf: z.string(),
      /** 模型里的材质名对到哪份材质。模型直接写了配置名就不用填。 */
      materials: z.record(z.string(), z.string()).default({}),
    }),
  ),
});
type Replacements = z.output<typeof modelSet>['models'];

const SETS = 'model_sets/';
const PLACES = ['scenes/', 'prefabs/'];

/** 把场景和预制体里的模型整套换掉，其余配置原样。省略 name 用 current.json 里写的那套。 */
export function applyModelSet(files: ReadonlyMap<string, unknown>, name?: string): Map<string, unknown> {
  const chosen = name ?? selection.parse(files.get(`${SETS}current`)).use;
  const data = files.get(SETS + chosen);
  if (data === undefined) throw new Error(`没有模型套装 content/${SETS}${chosen}.json`);
  const { models } = modelSet.parse(data);
  return new Map(
    [...files].map(([path, file]) => [
      path,
      PLACES.some((place) => path.startsWith(place)) ? replaceModels(file, models) : file,
    ]),
  );
}

function replaceModels(node: unknown, models: Replacements): unknown {
  if (Array.isArray(node)) return node.map((item) => replaceModels(item, models));
  if (typeof node !== 'object' || node === null) return node;
  const fields = Object.fromEntries(
    Object.entries(node).map(([key, value]) => [key, replaceModels(value, models)]),
  );
  // 材质名跟着模型走，旧模型的对照表不能留下
  if (typeof fields.gltf === 'string' && Object.hasOwn(models, fields.gltf))
    return { ...fields, ...models[fields.gltf] };
  return fields;
}
