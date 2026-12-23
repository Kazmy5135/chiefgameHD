import { expect, it } from 'vitest';
import type { World } from '../src/engine/ecs/world.ts';
import { findGround, isSolid } from '../src/engine/scene/volumes.ts';
import { readContent } from '../tools/lib/content.ts';
import { spawnScene } from './spawnScene.ts';

/** 玩家身子的半径，米。玩法按 0.3 走，这里放宽到 0.45。 */
const RADIUS = 0.45;
/** 脚下至少这么宽一圈有地，米。 */
const FOOTING = 0.25;
/** 跨得上去的台阶，米。 */
const STEP = 0.65;
/** 在离脚这几个高度查有没有撞上，米：膝、腰、头。 */
const HEIGHTS = [0.7, 1.2, 1.9];
/** 一格多大，米。 */
const CELL = 0.2;
const RIM = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);

/** 站在这里脚下多高；踩空或者身子挤进墙里就没有。 */
function standingHeight(world: World, x: number, y: number, z: number): number | undefined {
  const ground = findGround(world, [x, y, z], STEP)?.height;
  if (ground === undefined) return undefined;
  const isFree = RIM.every(
    ([dx, dz]) =>
      findGround(world, [x + dx * FOOTING, ground, z + dz * FOOTING], STEP) !== undefined &&
      HEIGHTS.every((height) =>
        [RADIUS / 2, RADIUS].every((r) => !isSolid(world, [x + dx * r, ground + height, z + dz * r])),
      ),
  );
  return isFree ? ground : undefined;
}

const cellOf = (x: number, z: number): string => `${Math.round(x / CELL)},${Math.round(z / CELL)}`;

/** 从一点出发一格一格走，返回走得到的全部格子。 */
function roam(world: World, [x, z]: readonly [number, number]): Set<string> {
  const front = [{ i: Math.round(x / CELL), j: Math.round(z / CELL), y: 0.5 }];
  const reached = new Set([cellOf(x, z)]);
  for (let at = front.pop(); at; at = front.pop()) {
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const [i, j] = [at.i + di, at.j + dj];
      if (reached.has(`${i},${j}`)) continue;
      const y = standingHeight(world, i * CELL, at.y, j * CELL);
      // 只算能走回来的：下去的台阶也要上得来
      if (y === undefined || at.y - y > STEP) continue;
      reached.add(`${i},${j}`);
      front.push({ i, j, y });
    }
  }
  return reached;
}

it('从闸门棚出发，沸雨檐城要去的地方都走得到，也走得回来', { timeout: 60_000 }, () => {
  const reached = roam(spawnScene(readContent(), 'scald_eaves'), [5.6, 21.8]);
  const places: Record<string, [number, number]> = {
    大穹顶: [-2.6, -13],
    长栈道: [-18, -33],
    桥边小棚: [-29.6, -56.2],
    石滩: [-20, -52],
    旧王的桥拱: [-20, -63],
    腌肉棚: [14.6, -7.6],
    铁釜: [3.4, -27],
    锅炉肚子里的走道: [13.2, -27],
    空蟹壳: [3.4, -47.6],
    零号桥拱: [0, -61],
    东边铁座跟前: [-7.8, -46.6],
    西边铁座跟前: [-30.2, -49.2],
    老汽包肚子底下: [30, 16],
    泵亭: [31, 25.2],
  };
  const missed = Object.entries(places).filter(([, [x, z]]) => !reached.has(cellOf(x, z)));
  expect(missed.map(([name]) => name)).toEqual([]);
});
