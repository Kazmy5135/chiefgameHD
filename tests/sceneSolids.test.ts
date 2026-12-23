import { expect, it } from 'vitest';
import { type BareSpot, findBareBulk, readDressedContent } from '../tools/lib/bareBulk.ts';
import { spawnScene } from './spawnScene.ts';

/** 故意不放碰撞盒的地方。加一条要写清为什么；范围是 [最小 x, 最小 z, 最大 x, 最大 z]。 */
const LEFT_OPEN: readonly (BareSpot & { readonly why: string })[] = [
  { model: 'models/shore_reeds.glb', bounds: [-4, 34, 0, 37], why: '芦苇，拨开就过去了' },
  { model: 'models/boiler_belly.glb', bounds: [9.5, -24, 11.5, -22], why: '管口，过路管从这里钻出来' },
];

const isInside = (inner: BareSpot['bounds'], outer: BareSpot['bounds']): boolean =>
  inner[0] >= outer[0] && inner[1] >= outer[1] && inner[2] <= outer[2] && inner[3] <= outer[3];

it('立着的大件都有碰撞盒，不然怪和人会从里面穿过去', async () => {
  const bare = await findBareBulk(spawnScene(readDressedContent('sculta'), 'scald_eaves'));
  const missed = bare.filter(
    ({ model, bounds }) => !LEFT_OPEN.some((spot) => spot.model === model && isInside(bounds, spot.bounds)),
  );
  expect(
    missed.map(
      ({ model, bounds }) => `${model} 在 x ${bounds[0]}～${bounds[2]}、z ${bounds[1]}～${bounds[3]}`,
    ),
  ).toEqual([]);
}, 60_000);
