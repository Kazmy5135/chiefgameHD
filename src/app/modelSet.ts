import { z } from 'zod';

/** content/model_sets/current.json：正在用哪一套模型。本机有 _current.json 就听它的，试没提交的模型时不用改仓库。 */
const selection = z.strictObject({ use: z.string() });

const triple = z.tuple([z.number(), z.number(), z.number()]);

/** 换上去的一件。位置和角度省略时和原来那件重合。 */
const piece = z.strictObject({
  gltf: z.string(),
  /** 模型里的材质名对到哪份材质。模型直接写了配置名就不用填。 */
  materials: z.record(z.string(), z.string()).optional(),
  position: triple.optional(),
  rotation: triple.optional(),
});
type Piece = z.output<typeof piece>;

/** 一套模型。没列的照旧用场景和预制体里写的那个。 */
export const modelSet = z.strictObject({
  note: z.string(),
  /** 场景和预制体里写的模型（或生成器读的配置），各换成哪几件；空的就是拿掉。 */
  replace: z.record(z.string(), z.array(piece)),
  /** 往哪个场景另外加几件，给几件灰模合成一件的模型用。 */
  add: z.record(z.string(), z.array(piece)).default({}),
});
type ModelSet = z.output<typeof modelSet>;

const SETS = 'model_sets/';
const PLACES = ['scenes/', 'prefabs/'];

type Json = Readonly<Record<string, unknown>>;

/** 把场景和预制体里的模型整套换掉，其余配置原样。省略 name 用正在用的那套。 */
export function applyModelSet(files: ReadonlyMap<string, unknown>, name?: string): Map<string, unknown> {
  const chosen = name ?? selection.parse(files.get(`${SETS}_current`) ?? files.get(`${SETS}current`)).use;
  const data = files.get(SETS + chosen);
  if (data === undefined) throw new Error(`没有模型套装 content/${SETS}${chosen}.json`);
  const { replace, add } = modelSet.parse(data);
  const replaced = new Map(files);
  for (const [path, file] of files)
    if (PLACES.some((place) => path.startsWith(place))) replaced.set(path, replaceModels(file, replace));
  for (const [scene, pieces] of Object.entries(add)) {
    const file = replaced.get(scene);
    if (!isObject(file)) throw new Error(`模型套装 ${chosen} 要往 ${scene} 里加东西，但没有这个场景`);
    replaced.set(scene, { ...file, entities: [...listOf(file.entities), ...pieces.map(toEntity)] });
  }
  return replaced;
}

/** 换上的几件都挂成子实体：原来的实体还在，灯、挡雨、碰撞都不受影响。挂在骨头上的跟着换上的第一件走。 */
function replaceModels(node: unknown, replace: ModelSet['replace']): unknown {
  if (Array.isArray(node)) return node.map((item) => replaceModels(item, replace));
  if (!isObject(node)) return node;
  const fields: Json = Object.fromEntries(
    Object.entries(node).map(([key, value]) => [key, replaceModels(value, replace)]),
  );
  if (!isObject(fields.components) || !isObject(fields.components.Model)) return fields;
  const { Model: model, ...components } = fields.components;
  const source = sourceOf(model as Json);
  if (typeof source !== 'string' || !Object.hasOwn(replace, source)) return fields;
  const [attached, others] = partition(listOf(fields.children), isAttached);
  const pieces = replace[source].map(toEntity);
  if (attached.length > 0) {
    if (pieces.length === 0) throw new Error(`${source} 被拿掉了，挂在它骨头上的没处挂`);
    pieces[0] = { ...pieces[0], children: attached };
  }
  return { ...fields, components, children: [...others, ...pieces] };
}

/** 模型文件；生成器做的看它读哪份配置，如怪物的方块骨架 `creatures/old_boiler/blockout`。 */
function sourceOf({ gltf, params }: Json): unknown {
  return gltf ?? (isObject(params) ? params.config : undefined);
}

function toEntity({ gltf, materials, position, rotation }: Piece): Json {
  return { components: { Transform: { position, rotation }, Model: { gltf, materials } } };
}

function isAttached(child: unknown): boolean {
  return isObject(child) && isObject(child.components) && 'Attachment' in child.components;
}

function partition<T>(items: readonly T[], test: (item: T) => boolean): [T[], T[]] {
  return [items.filter(test), items.filter((item) => !test(item))];
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}
