import type { HunterState } from '#game';
import { approach, type Moment, type Reaction } from './reaction.ts';
import { socketOn } from './sockets.ts';

/** 淋多少秒汽才冒到最浓，进屋檐后多少秒散完。 */
const HEATING = 7;
const COOLING = 9;
/** 肩和帽子离脚底多高，米。 */
const SHOULDERS = 1.5;
const HAT = 1.82;
/** 跑起来蹚水，水花最大，米/秒。 */
const FULL_WADE = 4.8;

/** 锤头顶上的泄汽钮，蓄满力时喷一口。 */
const HAMMER_VENT = 'socket_steam';

/** 人身上的：淋雨冒汽、蹚水、脚步、翻滚、落水。 */
export class HunterBody implements Reaction {
  /** 身上多烫，0–1。 */
  private heat = 0;

  update(moment: Moment): void {
    const { game, events, nozzles, dt } = moment;
    const { hunter } = game;
    if (events.some(({ type }) => type === 'restarted' || type === 'respawned')) this.heat = 0;
    this.heat = approach(this.heat, hunter.isScalded ? 1 : 0, hunter.isScalded ? HEATING : COOLING, dt);
    const parent = hunter.entity;
    nozzles.stream('soak.shoulders', 'soak_steam', this.heat, { position: [0, SHOULDERS, 0], parent });
    nozzles.stream('soak.hat', 'soak_steam', this.heat * 0.6, { position: [0, HAT, 0], scale: 0.6, parent });
    nozzles.stream('wade', 'wade_splash', wading(hunter), { position: [0, 0, 0], parent });
    this.react(moment);
  }

  private react({ world, events, nozzles, game: { hunter } }: Moment): void {
    for (const event of events) {
      if (event.type === 'footstep') {
        const scale = event.isRunning || event.isLaden ? 1.3 : 1;
        nozzles.burst('step_splash', { position: event.position, scale });
      } else if (event.type === 'action' && event.name === 'roll') {
        nozzles.burst('roll_splash', { position: [0, 0, 0], parent: hunter.entity });
      } else if (event.type === 'charged') {
        const vent = socketOn(world, hunter.entity, HAMMER_VENT);
        if (vent)
          nozzles.burst('hammer_vent', { position: [0, 0, 0], parent: vent.entity, node: HAMMER_VENT });
      } else if (event.type === 'fell_in') {
        nozzles.burst('plunge', { position: event.position });
      } else if (event.type === 'down') {
        nozzles.burst('hammer_tap', { position: event.position });
      }
    }
  }
}

function wading({ locomotion }: HunterState): number {
  return locomotion.isWading && locomotion.isGrounded ? Math.min(locomotion.speed / FULL_WADE, 1) : 0;
}
