import * as THREE from 'three';
import type { LayoutTable } from './source.ts';

/** 一个能单独替换的部件：灰模里的一组顶层物件。 */
export interface LayoutPart {
  readonly name: string;
  readonly objects: THREE.Object3D[];
}

const NEAR = 0.01;

/** 把灰模的顶层物件按尺寸表里的坐标认出来，归成部件。 */
export function splitParts(scene: THREE.Scene, table: LayoutTable): LayoutPart[] {
  const parts = new Map<string, LayoutPart>();
  for (const object of scene.children) {
    const name = nameOf(object, table);
    const part = parts.get(name) ?? { name, objects: [] };
    part.objects.push(object);
    parts.set(name, part);
  }
  return [...parts.values()];
}

function nameOf(object: THREE.Object3D, table: LayoutTable): string {
  return nameByPosition(object, table) ?? nameByContent(object, table);
}

function nameByPosition(object: THREE.Object3D, table: LayoutTable): string | undefined {
  const { position, rotation } = object;
  const isAt = (x: number, z: number): boolean =>
    Math.abs(position.x - x) < NEAR && Math.abs(position.z - z) < NEAR;

  const walk = [...table.walks, table.plaza.walk].findIndex(([a, b]) => {
    const heading = Math.atan2(b[0] - a[0], b[1] - a[1]);
    return isAt(a[0], a[1]) && Math.abs(rotation.y - heading) < NEAR;
  });
  if (walk >= 0) return `walkway_${walk}`;
  const post = table.lampPosts.findIndex(([x, z]) => isAt(x, z));
  if (post >= 0) return `lamp_post_${post}`;
  const boiler = table.boilers.findIndex(([x, z]) => isAt(x, z));
  if (boiler >= 0) return `boiler_${boiler}`;
  // 同一处还有广场的地板和格线，它们是单个网格
  if (isAt(...table.plaza.boiler) && object instanceof THREE.Group) return 'placeholder_drum';

  for (const [name, value] of Object.entries(table)) {
    const { x, z } = value as { x?: number; z?: number };
    if (x !== undefined && z !== undefined && isAt(x, z)) return name;
  }
  return undefined;
}

/** 坐标直接写死在脚本里、尺寸表查不到的物件。 */
function nameByContent(object: THREE.Object3D, { bridge, plaza }: LayoutTable): string {
  const materials = new Set<string>();
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) materials.add((child.material as THREE.Material).name);
  });
  if (materials.has('beast')) return 'placeholder_sovereign';
  if (materials.has('')) return 'fords';

  const center = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
  const half = plaza.s / 2 + 1;
  if (Math.abs(center.x - plaza.x) < half && Math.abs(center.z - plaza.z) < half) return 'plaza';
  if (Math.abs(center.z - bridge.z) < bridge.depth) return 'bridge';
  return 'steam_main';
}
