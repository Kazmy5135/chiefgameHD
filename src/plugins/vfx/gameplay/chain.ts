import { WorldMatrix, type Entity, type World } from '#engine';
import type { Position } from '#game';
import { handOf } from './hand.ts';
import type { Moment, Reaction } from './reaction.ts';

/** 拖着的怪走到这么快，刮得最凶，米/秒。 */
const FULL_DRAG = 4;
/** 比这慢的不算在拖，米/秒。 */
const SLOWEST_DRAG = 0.4;

/** 钩链：钩在铁锚上的火星、绷直时抖落的水、拖怪时地上刮出来的。 */
export class Chain implements Reaction {
  update({ world, game: { hunter }, events, nozzles, dt }: Moment): void {
    for (const event of events) {
      const isLatched = event.type === 'hook' && event.step === 'latched';
      if (isLatched && event.target === undefined)
        nozzles.burst('hit_iron', { position: event.position, scale: 0.75 });
      // 钩住的那一下绷直一次，开始往回拽再绷直一次
      if (isLatched || (event.type === 'action' && event.name === 'hook_pull'))
        nozzles.burst('chain_shake', along(handOf(world, hunter), hunter.hook.tip));
    }
    for (const event of events)
      if (event.type === 'taut') nozzles.burst('chain_shake', { position: event.position, scale: [1, 3, 1] });
    const { phase, target } = hunter.hook;
    if (phase !== 'latched' || target === undefined) {
      nozzles.stream('drag', 'drag_scrape', 0, { position: hunter.position });
      return;
    }
    const { position, speed } = motionOf(world, target, dt);
    const strength = speed < SLOWEST_DRAG ? 0 : Math.min(speed / FULL_DRAG, 1);
    nozzles.stream('drag', 'drag_scrape', strength, { position });
  }
}

/** chain_shake 是沿 +Y 的一根，长 1 米，拉长到整条链。 */
function along(from: Position, to: Position): { position: Position; up: Position; scale: Position } {
  const up: Position = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const length = Math.max(Math.hypot(...up), 0.1);
  return {
    position: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2],
    up,
    scale: [1, length, 1],
  };
}

function motionOf(world: World, entity: Entity, dt: number): { position: Position; speed: number } {
  const matrix = world.get(entity, WorldMatrix);
  if (!matrix) return { position: [0, 0, 0], speed: 0 };
  const { current, previous } = matrix;
  const travelled = Math.hypot(current[12] - previous[12], current[14] - previous[14]);
  return { position: [current[12], current[13], current[14]], speed: dt > 0 ? travelled / dt : 0 };
}
