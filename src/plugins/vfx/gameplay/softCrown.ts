import type { Moment, Reaction } from './reaction.ts';
import { socketOn } from './sockets.ts';

/** 头冠在这根骨头上，冠的中间在它上面多高，米；冠半径 1.75 米，放大到刚好从壳外面冒，在里面冒看不见。 */
const CROWN = { node: 'crown', height: 1.45, scale: 1.5 } as const;

/** 旧王的头冠淋软了：翻起一股汽、碎皮往下掉，之后一直皱着冒汽，快变硬时汽先弱下去。 */
export class SoftCrown implements Reaction {
  private wasSoft = false;

  update({ world, game: { boss }, nozzles }: Moment): void {
    const softness = boss && boss.softTotal > 0 ? boss.softLeft / boss.softTotal : 0;
    const socket = boss && socketOn(world, boss.entity, CROWN.node);
    if (!socket) return;
    const { node, height, scale } = CROWN;
    const placement = { position: [0, height, 0], scale, parent: socket.entity, node };
    if (softness > 0 && !this.wasSoft) nozzles.burst('crown_soften', placement);
    nozzles.stream('crown', 'crown_soft', softness > 0 ? 0.4 + 0.6 * softness : 0, placement);
    this.wasSoft = softness > 0;
  }
}
