import type { GameEvent } from '#game';

/** 还不能出声的时候攒下的事：素材没载完，或者人刚点第一下、浏览器还没放开。 */
export class Backlog {
  private opening: GameEvent | undefined;
  private readonly bosses: GameEvent[] = [];
  private readonly states = new Map<unknown, GameEvent>();

  /** 过去了的脚步、挥锤不补，不然一下子全响。只留开门、旧王到了哪一段、每只怪现在的状态。 */
  add(events: readonly GameEvent[]): void {
    for (const event of events) {
      if (event.type === 'restarted') this.clear();
      else if (event.type === 'started') this.opening = event;
      else if (event.type === 'boss') this.bosses.push(event);
      else if (event.type === 'creature' && event.event === 'state') this.states.set(event.entity, event);
    }
  }

  /** 能出声了：取走，只取一次。 */
  take(): GameEvent[] {
    const events = [...(this.opening ? [this.opening] : []), ...this.bosses, ...this.states.values()];
    this.clear();
    return events;
  }

  private clear(): void {
    this.opening = undefined;
    this.bosses.length = 0;
    this.states.clear();
  }
}
