/**
 * 把效果图目录里的灰模转成本仓库的配置和模型，不手抄坐标。灰模改了就重跑：
 *   pnpm import-layout --concept-dir <效果图目录>
 * 省略参数时用环境变量 CHIEFGAME_CONCEPT_DIR。
 *
 * 产出（都会被覆盖，不要手改）：
 *   content/cameras/scald_eaves.json     机位、对应效果图、颜色取样点
 *   content/scenes/scald_blockout.json   灰模场景，每个部件一个实体
 *   public/assets/models/blockout/*.glb  各部件的灰模
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';
import prettier from 'prettier';
import type { EntityConfig } from '../src/engine/scene/sceneConfig.ts';
import { conceptDirectory } from './lib/concept.ts';
import { ROOT } from './lib/paths.ts';
import { extractLights, lampPrefab, transformOf } from './layout/entities.ts';
import { hashMesh, mergeMeshes, writeGlb, type MergedMesh } from './layout/mesh.ts';
import { splitParts, type LayoutPart } from './layout/parts.ts';
import { buildCameras } from './layout/shots.ts';
import { loadLayout } from './layout/source.ts';

const MODELS = 'models/blockout';

/** 灰模材质 → 正式材质。没列出的先用灰模自己的颜色。 */
const MATERIALS: Readonly<Record<string, string>> = {
  copper: 'materials/copper_aged',
  iron: 'materials/iron_cast',
  brass: 'materials/brass_worn',
  wood: 'materials/wood_plank',
  wood2: 'materials/wood_post',
  lamp: 'materials/lamp_glass',
};

/** 灰模里没有的水：铺满全场的泥沼；锅炉肚子里漏下来的光在水面上的亮斑。 */
const WATER: readonly EntityConfig[] = [
  {
    name: 'marsh',
    components: {
      Transform: { position: [0, 0, -20] },
      WaterBody: { profile: 'water/scald_marsh', lee: 60 },
    },
    children: [],
  },
  {
    name: 'belly_gleam',
    components: {
      Transform: { position: [15.6, 0, -27] },
      SunGleam: { radius: 6, spread: 8, reach: 10, strength: 25 },
    },
    children: [],
  },
];

const RAIN: EntityConfig = {
  name: 'rain',
  components: { Rain: { profile: 'rain/black_rain' } },
  children: [],
};

/** 灰模为了看得见，把水下路画在水面上；照 DESIGN 沉到 y = -0.12。 */
const SUNKEN: Readonly<Record<string, number>> = { fords: -0.15 };

interface ConvertedPart {
  readonly part: LayoutPart;
  readonly origin: THREE.Matrix4;
  readonly mesh: MergedMesh;
  readonly hash: string;
}

const isLamp = (object: THREE.Object3D): boolean => lampPrefab(object) !== undefined;
const directory = conceptDirectory();
const layout = await loadLayout(directory);
const parts = splitParts(layout.scene, layout.table).map(convertPart);

await rm(path.join(ROOT, 'public/assets', MODELS), { recursive: true, force: true });
await mkdir(path.join(ROOT, 'public/assets', MODELS), { recursive: true });
const models = new Map([...lampModels(), ...parts.map((part) => [modelName(part), part.mesh] as const)]);
for (const [name, mesh] of models)
  if (mesh.length > 0) await writeGlb(path.join(ROOT, 'public/assets', MODELS, `${name}.glb`), name, mesh);

const notes = await readFile(path.join(directory, 'notes.md'), 'utf8');
await writeJson('content/cameras/scald_eaves.json', buildCameras(layout, notes));
await writeJson('content/scenes/scald_blockout.json', {
  title: '沸雨檐城（灰模）',
  weather: 'weather/scald_cycle',
  look: 'looks/amber_and_ash',
  cameras: 'cameras/scald_eaves',
  levels: { water: 0, lowestGround: -0.6 },
  entities: [...WATER, ...parts.map(toEntity), RAIN],
});
console.log(`${parts.length} 个部件，${models.size} 个模型`);

function convertPart(part: LayoutPart): ConvertedPart {
  const { objects } = part;
  // 只有一个物件时沿用它的原点，形状相同的部件才能共用模型
  const origin = objects.length === 1 ? objects[0].matrixWorld : new THREE.Matrix4();
  const mesh = mergeMeshes(objects, origin, isLamp);
  return { part, origin, mesh, hash: hashMesh(mesh) };
}

/** 几个部件共用时去掉编号：boiler_0 到 boiler_4 都用 boiler。 */
function modelName({ part, hash }: ConvertedPart): string {
  const isShared = parts.filter((other) => other.hash === hash).length > 1;
  return isShared ? part.name.replace(/_\d+$/, '') : part.name;
}

function toEntity(converted: ConvertedPart): EntityConfig {
  const { part, origin, mesh } = converted;
  const names = mesh.map(({ material }) => material.name).filter((name) => name in MATERIALS);
  const materials = Object.fromEntries(names.map((name) => [name, MATERIALS[name]]));
  const Model = { gltf: `${MODELS}/${modelName(converted)}.glb`, materials };
  const placed = new THREE.Matrix4().makeTranslation(0, SUNKEN[part.name] ?? 0, 0).multiply(origin);
  return {
    name: part.name,
    components: { Transform: transformOf(placed), ...(mesh.length > 0 && { Model }) },
    children: extractLights(part.objects, origin),
  };
}

/** 两种吊灯各出一个模型，给 prefabs/lamp_amber.json 和 lamp_red.json 用。 */
function lampModels(): Map<string, MergedMesh> {
  const lamps = new Map<string, MergedMesh>();
  layout.scene.traverse((object) => {
    const prefab = lampPrefab(object);
    if (!prefab) return;
    lamps.set(
      path.basename(prefab),
      mergeMeshes([object], object.matrixWorld, () => false),
    );
  });
  return lamps;
}

async function writeJson(file: string, value: object): Promise<void> {
  const options = await prettier.resolveConfig(path.join(ROOT, file));
  const text = await prettier.format(JSON.stringify(value), { ...options, parser: 'json' });
  await writeFile(path.join(ROOT, file), text);
}
