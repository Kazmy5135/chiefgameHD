import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

type Point2 = readonly [number, number];
type Point3 = readonly [number, number, number];

export interface LayoutCamera {
  readonly pos: Point3;
  readonly look: Point3;
  readonly fov: number;
  /** 坐标写在哪个部件自己的坐标系里。 */
  readonly local?: string;
}

/** 灰模脚本里的尺寸表。只声明用得到的字段。 */
export interface LayoutTable {
  readonly walks: readonly (readonly [Point2, Point2])[];
  readonly lampPosts: readonly (readonly [number, number, number])[];
  readonly boilers: readonly Point2[];
  readonly bridge: { readonly z: number; readonly depth: number };
  readonly plaza: {
    readonly x: number;
    readonly z: number;
    readonly s: number;
    readonly boiler: Point2;
    readonly walk: readonly [Point2, Point2];
  };
  readonly [part: string]: unknown;
}

interface LayoutModule {
  readonly CAMS: Readonly<Record<string, LayoutCamera>>;
  readonly L: LayoutTable;
  build(
    three: typeof THREE,
    scene: THREE.Object3D,
    options: { boss: boolean; full: boolean; drum: (parent: THREE.Object3D) => void },
  ): { mat: Record<string, THREE.Material> };
}

interface MonstersModule {
  monsters(three: typeof THREE): {
    R: { drum(parent: THREE.Object3D, options: { sit: boolean; dark: boolean }): void };
    m: Record<string, THREE.Material>;
  };
}

export interface Layout {
  readonly cameras: Readonly<Record<string, LayoutCamera>>;
  readonly table: LayoutTable;
  /** 摆好全部物件的灰模，材质都有名字。 */
  readonly scene: THREE.Scene;
}

/** 执行效果图目录里的 layout.js，得到和效果图一致的灰模。目录只读。 */
export async function loadLayout(conceptDirectory: string): Promise<Layout> {
  const load = (file: string): Promise<unknown> =>
    import(pathToFileURL(path.join(conceptDirectory, '_blockout', file)).href);
  const layout = (await load('layout.js')) as LayoutModule;
  const { monsters } = (await load('monsters.js')) as MonstersModule;

  const scene = new THREE.Scene();
  const beasts = monsters(THREE);
  const drum = (parent: THREE.Object3D): void => beasts.R.drum(parent, { sit: true, dark: true });
  const { mat } = layout.build(THREE, scene, { boss: true, full: true, drum });
  for (const [name, material] of [...Object.entries(beasts.m), ...Object.entries(mat)]) material.name = name;
  scene.updateMatrixWorld(true);
  return { cameras: layout.CAMS, table: layout.L, scene };
}
