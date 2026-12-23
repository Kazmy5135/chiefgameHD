import * as THREE from 'three';
import type { EntityConfig } from '../../src/engine/scene/sceneConfig.ts';

/** 灰模的灯强度乘它等于本引擎的坎德拉，和 prefabs/lamp_*.json 的亮度对齐。 */
const CANDELA_PER_LAYOUT_UNIT = 1.6;

/** 灰模的灯色 → 预制体。炉口的火光不是吊灯，不在这里。 */
const LAMP_PREFABS: Readonly<Record<number, string>> = {
  0xffa64d: 'prefabs/lamp_amber',
  0xff7a38: 'prefabs/lamp_red',
};

/** 吊灯是一个直接装着已知灯色点光的组。 */
export function lampPrefab(object: THREE.Object3D): string | undefined {
  const light = object.children.find((child) => child instanceof THREE.PointLight);
  return light && LAMP_PREFABS[light.color.getHex()];
}

/** 部件里的吊灯和火光，变成相对 origin 的子实体。 */
export function extractLights(objects: readonly THREE.Object3D[], origin: THREE.Matrix4): EntityConfig[] {
  const toOrigin = origin.clone().invert();
  const entities: EntityConfig[] = [];
  const visit = (object: THREE.Object3D): void => {
    const Transform = transformOf(toOrigin.clone().multiply(object.matrixWorld));
    const prefab = lampPrefab(object);
    if (prefab) {
      entities.push({ prefab, components: { Transform }, children: [] });
      return;
    }
    if (object instanceof THREE.PointLight) {
      const { position } = Transform;
      entities.push({
        name: 'fire',
        components: { Transform: { position }, Light: fireOf(object) },
        children: [],
      });
    }
    object.children.forEach(visit);
  };
  objects.forEach(visit);
  return entities;
}

function fireOf(light: THREE.PointLight): Record<string, unknown> {
  return {
    kind: 'point',
    color: `#${light.color.getHexString()}`,
    intensity: Math.round(light.intensity * CANDELA_PER_LAYOUT_UNIT),
    range: light.distance,
    radius: 0.3,
    castShadow: true,
    flicker: 0.15,
  };
}

/** 矩阵 → 场景配置里的 Transform，角度用度。灰模没有缩放过的组带灯，遇到就报错。 */
export function transformOf(matrix: THREE.Matrix4): Record<string, unknown> {
  const [position, rotation, scale] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
  matrix.decompose(position, rotation, scale);
  const euler = new THREE.Euler().setFromQuaternion(rotation, 'XYZ');
  const degrees = [euler.x, euler.y, euler.z].map((angle) => round(THREE.MathUtils.radToDeg(angle)));
  return {
    position: position.toArray().map(round),
    ...(degrees.some((angle) => angle !== 0) && { rotation: degrees }),
  };
}

export function round(value: number): number {
  return Math.round(value * 1000) / 1000 || 0;
}
