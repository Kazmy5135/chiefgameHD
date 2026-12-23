import type { GameEvent, Position, Surface } from '#game';
import type { PartMaterials } from './partMaterials.ts';
import type { Moment, Reaction } from './reaction.ts';

type HitEvent = Extract<GameEvent, { type: 'hit' }>;
type ClangEvent = Extract<GameEvent, { type: 'clang' }>;

/** 命中点常在身子里面，往回退一点才喷得出来，米。 */
const BACK_OFF = 0.12;
const HOOK_SCALE = 0.75;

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
      if (event.type === 'hit') {
        const isHeavy = event.weapon === 'smash' || event.isKill;
        nozzles.burst(`hit_${this.materials.of(event)}${isHeavy ? '_heavy' : ''}`, {
          ...facingStriker(event),
          scale: event.weapon === 'hook' ? HOOK_SCALE : 1,
        });
        if (event.limb === 'severed') nozzles.burst('limb_cut', { position: event.position });
      } else if (event.type === 'clang') {
        // 蓄力砸地是绕着落点的一圈，贴着地面；别的从打中的那一面崩回来
        const { position, power } = event;
        if (power > 0) nozzles.burst('hammer_slam', { position, scale: 0.6 + 0.5 * power });
        else nozzles.burst(SCENERY[event.surface], facingStriker(event));
      }
    }
  }
}

/** 碎屑朝抡锤的人这边、偏上崩。 */
function facingStriker({ position, direction }: HitEvent | ClangEvent): { position: Position; up: Position } {
  const [x, y, z] = direction;
  return {
    position: [position[0] - x * BACK_OFF, position[1] - y * BACK_OFF, position[2] - z * BACK_OFF],
    up: [-x, -y + 0.6, -z],
  };
}
