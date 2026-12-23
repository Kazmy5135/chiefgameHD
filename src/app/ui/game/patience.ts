import type { GameEvent } from '#game';

/** 连着几锤使不上劲，才开口。 */
const DULL_BLOWS = 3;

/** 数人连着几锤打在没露出来的弱点上。一趟只提醒一次，打对过一锤就重新数。 */
export class Patience {
  private blows = 0;
  private hasSaid = false;

  /** 这一下该提醒了。 */
  runsOut(event: GameEvent): boolean {
    if (event.type === 'restarted') {
      this.blows = 0;
      this.hasSaid = false;
    }
    if (event.type !== 'hit' || event.weapon === 'hook') return false;
    this.blows = event.isGuarded ? this.blows + 1 : 0;
    if (this.hasSaid || this.blows < DULL_BLOWS) return false;
    this.hasSaid = true;
    return true;
  }
}
