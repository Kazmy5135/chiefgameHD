import { WorldMatrix, type World } from '#engine';
import { mat4, vec3 } from 'wgpu-matrix';
import { FogBank } from '../emitters/components.ts';
import { positionOf } from '../emitters/position.ts';

/** 与 shaders/fog/medium.wgsl 一致：最多几团，每团几个数。 */
export const MAX_FOG_BANKS = 24;
const FLOATS_PER_BANK = 24;

export interface FogBankUniforms {
  readonly items: Float32Array;
  readonly count: number;
}

/** 收集场景里的雾团；超出上限时留下离相机近的。 */
export function collectFogBanks(world: World, camera: ArrayLike<number>, steam: number): FogBankUniforms {
  const eye = [camera[0], camera[1], camera[2]];
  const nearest = [...world.query(FogBank, WorldMatrix)]
    .map(([, bank, { current }]) => ({
      bank,
      matrix: current,
      distance: vec3.distance(positionOf(current), eye),
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, MAX_FOG_BANKS);

  const items = new Float32Array(MAX_FOG_BANKS * FLOATS_PER_BANK);
  nearest.forEach(({ bank, matrix }, i) => {
    const radii = bank.size.map((diameter) => Math.max(diameter / 2, 1e-3));
    const toLocal = mat4.inverse(mat4.scale(new Float32Array(matrix), radii));
    const row = (r: number): number[] => [toLocal[r], toLocal[4 + r], toLocal[8 + r], toLocal[12 + r]];
    const density = bank.density * (1 + bank.steam * (steam - 1));
    items.set(
      [
        ...row(0),
        ...row(1),
        ...row(2),
        ...bank.color,
        density,
        bank.breakup,
        bank.rise,
        bank.ambient,
        bank.grain,
        bank.wisps,
      ],
      i * FLOATS_PER_BANK,
    );
  });
  return { items, count: nearest.length };
}
