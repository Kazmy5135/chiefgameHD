import type { Entity } from '#engine';
import type { ActionName, Good, Position, Settlement } from './state.ts';

/** 脚下、打中的东西是什么料。 */
export type Surface = 'wood' | 'metal' | 'stone' | 'mud' | 'water' | 'flesh' | 'shell';

/** 玩法里发生的一件事。同一下打中的声音、火星、镜头都从同一条事件来，所以同一刻到。 */
export type GameEvent =
  /** 推门开始、暂停、接着玩、重来。 */
  | { readonly type: 'started' }
  | { readonly type: 'paused' }
  | { readonly type: 'resumed' }
  | { readonly type: 'restarted' }
  /** 走到下一段。 */
  | { readonly type: 'stage'; readonly from: string; readonly to: string }
  /** 老莫说话，文案的编号，如 `first_rain`。 */
  | { readonly type: 'line'; readonly id: string }
  /** 教一样东西，文案的编号，如 `hook`；每样一局只教一次。 */
  | { readonly type: 'tip'; readonly id: string }
  /** 天：雨前预警、雨墙到、雨停。 */
  | { readonly type: 'rain'; readonly stage: 'warning' | 'start' | 'stop' }
  | {
      readonly type: 'footstep';
      readonly position: Position;
      readonly surface: Surface;
      readonly isRunning: boolean;
      /** 扛着大件，脚步重。 */
      readonly isLaden: boolean;
    }
  /** 人开始做一个动作：抡、蓄、甩钩、翻滚、挨打…… */
  | {
      readonly type: 'action';
      readonly name: ActionName;
      readonly position: Position;
    }
  /** 锤子抡下来带风的那一刻，打没打中都有。 */
  | { readonly type: 'whoosh'; readonly isHeavy: boolean; readonly position: Position }
  /** 蓄力蓄满的那一刻。 */
  | { readonly type: 'charged'; readonly position: Position }
  /** 打中怪。 */
  | {
      readonly type: 'hit';
      readonly weapon: 'hammer' | 'smash' | 'hook';
      readonly target: Entity;
      /** 哪种怪，如 `kettle_crab`。 */
      readonly creature: string;
      readonly part: string;
      readonly position: Position;
      /** 力往哪个方向，单位向量。 */
      readonly direction: Position;
      readonly damage: number;
      /** shell 打在甲上溅火星，flesh 见血。 */
      readonly surface: 'shell' | 'flesh';
      /** 蓄力几成，0–1；平常一锤和钩子是 0。 */
      readonly power: number;
      /** 这一下让某条肢体松了手、断了。 */
      readonly limb: 'loose' | 'severed' | undefined;
      /** 打在露出来的弱点上。 */
      readonly isWeakSpot: boolean;
      readonly isKill: boolean;
      /** 顿了几秒。 */
      readonly hitStop: number;
    }
  /** 锤子砸在墙、柱子、地上。 */
  | {
      readonly type: 'clang';
      readonly position: Position;
      readonly direction: Position;
      readonly surface: Surface;
      /** 蓄力几成，0–1；平常一锤是 0。 */
      readonly power: number;
    }
  /** 钩子：脱手、钩住（target 没有就是钩在铁锚上）、够不着、收回手里。 */
  | {
      readonly type: 'hook';
      readonly step: 'thrown' | 'latched' | 'missed' | 'returned';
      readonly position: Position;
      readonly target: Entity | undefined;
    }
  /** 人挨打。scald 是淋雨、踩烫水，半秒报一次。 */
  | {
      readonly type: 'hurt';
      /** 怪的招式种类，如 `sweep`、`pound`；雨是 `scald`，掉深水是 `drown`。 */
      readonly kind: string;
      readonly source: Entity | undefined;
      readonly damage: number;
      readonly health: number;
      readonly position: Position;
      readonly direction: Position;
    }
  /** 翻滚躲开了一下。 */
  | { readonly type: 'dodged'; readonly source: Entity; readonly position: Position }
  /** 掉进深水、爬回来、倒地、回到存取点。 */
  | { readonly type: 'fell_in' | 'climbed_out' | 'down' | 'respawned'; readonly position: Position }
  /** 走到一处屋檐，倒地会回到这里。 */
  | { readonly type: 'checkpoint'; readonly name: string; readonly position: Position }
  | {
      readonly type: 'creature_died';
      readonly entity: Entity;
      readonly creature: string;
      readonly position: Position;
    }
  /** 怪自己的动静，从 creatureReports 转来：换状态、动作信号、落脚。打中人看 hurt。 */
  | {
      readonly type: 'creature';
      readonly entity: Entity;
      /** 哪种怪，同 hit 里的写法。 */
      readonly creature: string;
      readonly event: 'state' | 'signal' | 'footfall';
      /** 换到的状态名、信号名，或者哪只脚。 */
      readonly name: string;
      /** 落脚点；其余是怪的位置。 */
      readonly position: Position;
      /** 落脚的轻重 0–1；其余是 1。 */
      readonly strength: number;
    }
  /** 割一刀、割下来；小件直接到手。 */
  | { readonly type: 'cut'; readonly position: Position; readonly isDone: boolean }
  | { readonly type: 'gained'; readonly good: Good; readonly position: Position }
  | { readonly type: 'lifted' | 'dropped'; readonly good: Good; readonly position: Position }
  /** 扛着的肉淋掉了一档成色。 */
  | { readonly type: 'spoiled'; readonly good: Good; readonly position: Position }
  /** 钢缆绷直了，开始往外拽。 */
  | { readonly type: 'taut'; readonly position: Position }
  /** 钢缆绕上一圈；turn 等于 turns 就拽动了。 */
  | { readonly type: 'cable'; readonly turn: number; readonly turns: number; readonly position: Position }
  | { readonly type: 'valve'; readonly name: string; readonly position: Position }
  /** 旧王换段，见 BossState.phase。 */
  | {
      readonly type: 'boss';
      readonly phase: 'woken' | 'loosened' | 'dragged' | 'down' | 'exposed' | 'retreated' | 'dead';
    }
  /** 怪自己的动静：换到哪个状态、动作里的信号、哪只脚落地。给声音用。 */
  | {
      readonly type: 'creature';
      readonly entity: Entity;
      /** 哪种怪，同 `hit`。 */
      readonly creature: string;
      readonly event: 'state' | 'signal' | 'footfall';
      readonly name: string;
      /** 落脚点；别的是怪站的地方。 */
      readonly position: Position;
      /** 落脚轻重，0–1；别的是 1。 */
      readonly strength: number;
    }
  | { readonly type: 'settled'; readonly settlement: Settlement };

export type GameEventType = GameEvent['type'];

/** 记下来的一条：id 一直往上加，重来也不归零；time 是模拟时间，秒。 */
export interface GameRecord {
  readonly id: number;
  readonly time: number;
  readonly event: GameEvent;
}

/** 留最近这么多条，每帧来取的绝不会漏。 */
const KEPT = 512;

export class GameEventLog {
  private records: GameRecord[] = [];
  private lastId = 0;

  get latest(): number {
    return this.lastId;
  }

  push(event: GameEvent, time: number): void {
    this.records.push({ id: ++this.lastId, time, event });
    if (this.records.length > KEPT * 2) this.records = this.records.slice(-KEPT);
  }

  after(id: number): readonly GameRecord[] {
    const first = this.records.findIndex((record) => record.id > id);
    return first < 0 ? [] : this.records.slice(first);
  }
}
