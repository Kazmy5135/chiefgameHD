import { expect, it } from 'vitest';
import type { World } from '../src/engine/ecs/world.ts';
import { findGround, isSolid } from '../src/engine/scene/volumes.ts';
import { levelSchema } from '../src/play/config/level.ts';
import { findNamed, placeOf } from '../src/play/scene/named.ts';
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

it('从闸门棚出发，沸雨檐城要去的地方都走得到，也走得回来', () => {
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

/** 绕缆的人要站得开、转得了身，镜头也退得出去：这么大一圈都是空的，米。 */
const ROOM = 2;
/** 头顶到这么高不能有东西，米。 */
const HEADROOM = [2.2, 2.6, 3];

/** 以这里为圆心的一圈全站得住，头顶也没东西。 */
function hasRoom(world: World, x: number, z: number): boolean {
  for (let dx = -ROOM; dx <= ROOM; dx += CELL) {
    for (let dz = -ROOM; dz <= ROOM; dz += CELL) {
      if (Math.hypot(dx, dz) > ROOM) continue;
      const at = [x + dx, z + dz] as const;
      const ground = findGround(world, [at[0], 0.5, at[1]], STEP + 0.1)?.height;
      if (ground === undefined) return false;
      if ([...HEIGHTS, ...HEADROOM].some((height) => isSolid(world, [at[0], ground + height, at[1]])))
        return false;
    }
  }
  return true;
}

it('每个铁座跟前都有半径 2 米的空地，站在正中就绕得到缆', () => {
  const content = readContent();
  const world = spawnScene(content, 'scald_eaves');
  const { anchors, anchorReach } = content.load('play/scald_eaves', levelSchema).boss;
  const crowded = anchors.filter(({ entity }) => {
    const [x, , z] = placeOf(world, findNamed(world, entity));
    for (let turn = 0; turn < 360; turn += 5) {
      const angle = (turn * Math.PI) / 180;
      const reach = anchorReach - 0.05;
      if (hasRoom(world, x + Math.cos(angle) * reach, z + Math.sin(angle) * reach)) return false;
    }
    return true;
  });
  expect(crowded.map(({ entity }) => entity)).toEqual([]);
});

/** 打旧王时人会到的范围，再往外留出一次扫飞的距离：[最小 x, 最小 z, 最大 x, 最大 z]，米。 */
const KING_ARENA = [-44, -75, 0, -43] as const;

it('旧王场地底下连成一片，被扫飞也不会落进深水缝里', () => {
  const world = spawnScene(readContent(), 'scald_eaves');
  const [minX, minZ, maxX, maxZ] = KING_ARENA;
  const gaps: string[] = [];
  for (let x = minX; x <= maxX; x += CELL) {
    for (let z = minZ; z <= maxZ; z += CELL)
      if (!findGround(world, [x, 0, z], STEP)) gaps.push(`${x.toFixed(1)}, ${z.toFixed(1)}`);
  }
  expect(gaps).toEqual([]);
});
