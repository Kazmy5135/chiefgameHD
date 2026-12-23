import type { GameEvent, Position, Surface } from '#game';
import type { Nozzles } from './nozzles.ts';
import type { PartMaterials } from './partMaterials.ts';
import type { Moment, Reaction } from './reaction.ts';

type HitEvent = Extract<GameEvent, { type: 'hit' }>;
type ClangEvent = Extract<GameEvent, { type: 'clang' }>;

/** 命中点常在身子里面，往回退一点才喷得出来，米。 */
const BACK_OFF = 0.12;
const HOOK_SCALE = 0.75;
/** 面朝上到这个程度就算地。 */
const FLOOR = 0.6;

/** 打在场景上用哪一套。 */
const SCENERY: Readonly<Record<Surface, string>> = {
  wood: 'hit_wood',
  metal: 'hit_iron',
  stone: 'hit_stone',
  mud: 'hammer_tap',
  water: 'hammer_tap',
  flesh: 'hit_flesh',
  shell: 'hit_horn',
};

/** 锤子和钩子落在怪身上、场景上。 */
export class Hits implements Reaction {
  private readonly materials: PartMaterials;

  constructor(materials: PartMaterials) {
    this.materials = materials;
  }

  update({ events, nozzles }: Moment): void {
    for (const event of events) {
      if (event.type === 'hit') this.strike(event, nozzles);
      else if (event.type === 'clang') clang(event, nozzles);
    }
    // 重砸打中了怪也震得到地；一下扫中几只，只起一圈
    const smash = events.find((event) => event.type === 'hit' && event.weapon === 'smash');
    if (smash?.type === 'hit') slam(smash.position, smash.power, nozzles);
  }

  private strike(event: HitEvent, nozzles: Nozzles): void {
    const { position, direction, weapon, isKill, isWeakSpot, isGuarded, limb } = event;
    const isHeavy = weapon === 'smash' || isKill;
    const spray = thrownFrom(position, [-direction[0], -direction[1], -direction[2]]);
    const burst = isGuarded ? 'hit_dull' : `hit_${this.materials.of(event)}${isHeavy ? '_heavy' : ''}`;
    nozzles.burst(burst, { ...spray, scale: weapon === 'hook' ? HOOK_SCALE : 1 });
    if (isWeakSpot && weapon !== 'hook' && this.materials.isPlated(event))
      nozzles.burst('plate_break', spray);
    if (limb === 'severed') nozzles.burst('limb_cut', { position });
  }
}

/** direction 是那个面朝哪。朝上的是地，重砸起一圈；墙和柱子崩回来一蓬。 */
function clang({ position, direction, surface, power }: ClangEvent, nozzles: Nozzles): void {
  if (power > 0 && direction[1] > FLOOR) slam(position, power, nozzles);
  else nozzles.burst(SCENERY[surface], { ...thrownFrom(position, direction), scale: 1 + 0.4 * power });
}

function slam(position: Position, power: number, nozzles: Nozzles): void {
  nozzles.burst('hammer_slam', { position, scale: 0.6 + 0.5 * power });
}

/** 碎屑顺着 away 崩出来，偏上一点。 */
function thrownFrom(position: Position, away: Position): { position: Position; up: Position } {
  const [x, y, z] = away;
  return {
    position: [position[0] + x * BACK_OFF, position[1] + y * BACK_OFF, position[2] + z * BACK_OFF],
    up: [x, y + 0.6, z],
  };
}
