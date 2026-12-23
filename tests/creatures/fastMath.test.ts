import { describe, expect, it } from 'vitest';
import { Random } from '../../src/engine/core/random.ts';
import { findGround } from '../../src/engine/scene/volumes.ts';
import { SceneGround } from '../../src/plugins/creatures/bridge/sceneGround.ts';
import { intoBox, outOfBox } from '../../src/plugins/creatures/creature/surroundings.ts';
import {
  quat,
  rotate,
  unrotate,
  type Vec3,
  vec3,
  yawRotation,
} from '../../src/plugins/creatures/math/vector.ts';
import { SceneWorld } from '../../tools/creatures/sceneWorld.ts';

const STEP_HEIGHT = 1.2;
const LOWEST = -5;

/** 每步要算几千次的几处写得绕，和直白的写法逐个对。 */
describe('省时间的写法和直白的写法算出来一样', () => {
  const random = new Random(5);
  const between = (min: number, max: number): number => min + (max - min) * random.next();
  const point = (reach: number): Vec3 => [between(-reach, reach), between(-3, 8), between(-reach, reach)];

  it('转进局部', () => {
    for (let i = 0; i < 500; i++) {
      const rotation = quat.normalize([between(-1, 1), between(-1, 1), between(-1, 1), between(-1, 1)]);
      const vector = point(4);
      const plain = rotate(vector, quat.conjugate(rotation));
      expect(vec3.distance(unrotate(vector, rotation), plain)).toBeLessThan(1e-9);
      // 写回自己身上也不能算错
      expect(vec3.distance(unrotate(vector, rotation, vector), plain)).toBeLessThan(1e-9);
    }
  });

  it('绕盒子的竖轴转', () => {
    for (let i = 0; i < 200; i++) {
      const [min, yaw, at]: [Vec3, number, Vec3] = [point(20), between(-4, 4), point(30)];
      const max = vec3.add(min, [2, 3, 4]);
      const center = vec3.lerp(min, max, 0.5);
      const plain = vec3.add(center, rotate(vec3.sub(at, center), yawRotation(yaw)));
      expect(vec3.distance(outOfBox({ min, max, yaw }, at), plain)).toBeLessThan(1e-9);
      expect(vec3.distance(intoBox({ min, max, yaw }, plain), at)).toBeLessThan(1e-9);
    }
  });

  it('沸雨檐城里到处找地面', () => {
    const { world } = new SceneWorld('scald_eaves', 0, (entities) => entities);
    const ground = new SceneGround(world, LOWEST);
    let onSlabs = 0;
    for (let i = 0; i < 4000; i++) {
      const at = point(70);
      const plain = findGround(world, at, STEP_HEIGHT);
      const { position, normal } = ground.project(at);
      expect(position[1]).toBeCloseTo(plain?.height ?? LOWEST, 3);
      if (!plain) continue;
      onSlabs++;
      expect(vec3.distance(normal as Vec3, [...plain.normal])).toBeLessThan(1e-3);
    }
    expect(onSlabs).toBeGreaterThan(200);
  });
});
