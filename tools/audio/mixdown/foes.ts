/** 怪和旧王的剧本：把每只的起手、出招、挨打、死走一遍，时刻照它们的动作文件。 */
import type { Entity } from '../../../src/engine/index.ts';
import type { BossState, GameEvent } from '../../../src/game/index.ts';
import { due, moveHunter, type Play, type Point, type Script } from './stage.ts';

type Beat = readonly [after: number, event: 'state' | 'signal' | 'footfall', name: string];
const HERE: Point = [6, 0.5, 5];
const FOE: Point = [6, 0.5, 1.5];
const ARCH: Point = [6, 3, -4];

/** 每种怪八秒。0.3 秒起警觉，1.5 秒出招，5 秒挨一锤，5.8 秒死。 */
const TURN = 11;
const HURT_AT = 5;
const DEATH_AT = 5.8;
const ATTACKS: Readonly<Record<string, readonly Beat[]>> = {
  kettle_crab: [
    [0, 'state', 'charge_l'],
    [2.2, 'state', 'slam'],
    [3.06, 'signal', 'impact'],
  ],
  roof_lamp: [
    [0, 'state', 'pour'],
    [1.64, 'signal', 'poured'],
    [2.6, 'state', 'whip'],
  ],
  false_rivet: [
    [0, 'state', 'popout'],
    [0.7, 'state', 'leap_ready'],
    [1.15, 'state', 'leap'],
    [1.45, 'state', 'unstick'],
    [1.45, 'signal', 'impact'],
    [2, 'state', 'gnaw'],
  ],
  pipe_worm: [
    [0, 'state', 'blast'],
    [2.9, 'state', 'snap'],
  ],
  false_eaves: [
    [0, 'state', 'stomp_l1'],
    [1.05, 'signal', 'impact'],
    [1.6, 'state', 'bite'],
    [3.2, 'signal', 'impact'],
  ],
  rain_catcher: [
    [0, 'state', 'dump'],
    [1.9, 'signal', 'gush'],
    [2.6, 'state', 'drink'],
  ],
  stoker: [
    [0, 'state', 'smash'],
    [1.27, 'signal', 'impact'],
    [1.5, 'state', 'breath'],
  ],
  old_boiler: [
    [0, 'state', 'stomp_l1'],
    [1.28, 'signal', 'impact'],
    [1.6, 'state', 'vent'],
  ],
};

function hammer(target: Entity, creature: string, position: Point): GameEvent {
  return {
    type: 'hit',
    weapon: 'hammer',
    target,
    creature,
    part: 'body',
    position,
    direction: [0, 0, -1],
    damage: 52,
    surface: 'shell',
    power: 0,
    limb: undefined,
    isWeakSpot: false,
    isGuarded: false,
    isKill: false,
    hitStop: 0.06,
  };
}

function beats(
  entity: Entity,
  creature: string,
  position: Point,
  from: number,
  list: readonly Beat[],
): Script {
  return list.map(([after, event, name]) => [
    from + after,
    { type: 'creature', entity, creature, event, name, position, strength: 1 },
  ]);
}

let turns: Script = [];

export const creatures: Play = {
  seconds: Object.keys(ATTACKS).length * TURN,
  from: 30,
  holdsWeather: true,
  step(cast, time, before) {
    if (before < 0) {
      moveHunter(cast, HERE, false);
      turns = Object.entries(ATTACKS).flatMap(([creature, attack], i): Script => {
        const [entity, start] = [cast.summon(FOE), i * TURN];
        const feet = [0.9, 1.1, 1.3].map((at): Beat => [at, 'footfall', 'l']);
        return [
          ...beats(entity, creature, FOE, start + 0.3, [[0, 'state', 'alert'], ...feet]),
          ...beats(entity, creature, FOE, start + 1.5, attack),
          [start + HURT_AT, hammer(entity, creature, FOE)],
          ...beats(entity, creature, FOE, start + DEATH_AT, [[0, 'state', 'death']]),
        ];
      });
    }
    return due(turns, time, before);
  },
};

type Stage = BossState['stage'];
type Phase = Extract<GameEvent, { type: 'boss' }>['phase'];
/** 旧王战缩成一分多钟：每一段打到什么、放什么招。 */
const KING_STAGES: readonly (readonly [from: number, stage: Stage, phase: Phase])[] = [
  [2, 'legs', 'woken'],
  [27, 'drag', 'loosened'],
  [48, 'hard', 'down'],
  [54, 'soft', 'exposed'],
  [70, 'dying', 'dead'],
];
const KING: readonly Beat[] = [
  [0.5, 'state', 'asleep'],
  [2, 'state', 'wake'],
  [7, 'state', 'sweep'],
  [11, 'state', 'pound'],
  [12.65, 'signal', 'impact'],
  [13.95, 'signal', 'unstick'],
  [14.8, 'signal', 'loose'],
  [16, 'state', 'grab_l'],
  [18.5, 'state', 'throw_l'],
  [21.2, 'signal', 'tearing'],
  [22, 'signal', 'severed'],
  [27, 'state', 'ink'],
  [33, 'state', 'quake'],
  [34.62, 'signal', 'quake'],
  [40, 'state', 'drag'],
  [41.5, 'signal', 'slip'],
  [43, 'signal', 'slip'],
  [44.82, 'signal', 'keystone'],
  [46.5, 'state', 'crash'],
  [47.5, 'state', 'landed'],
  [47.52, 'signal', 'impact'],
  [50, 'state', 'soften'],
  [55.4, 'state', 'exposed'],
  [64, 'state', 'retreat'],
  [70, 'state', 'death'],
  [78, 'state', 'dead'],
];

let fight: Script = [];

export const king: Play = {
  seconds: 84,
  from: 30,
  holdsWeather: true,
  step(cast, time, before) {
    if (before < 0) {
      moveHunter(cast, HERE, false);
      const entity = cast.summon(ARCH);
      const hits = [20, 21, 57, 58, 60].map((at) => [at, hammer(entity, 'eaves_sovereign', ARCH)] as const);
      const phases = KING_STAGES.map(([from, , phase]) => [from, { type: 'boss', phase }] as const);
      fight = [...beats(entity, 'eaves_sovereign', ARCH, 0, KING), ...hits, ...phases];
      cast.game.boss = {
        entity,
        health: 1000,
        healthMax: 1000,
        limbs: { severed: 0, needed: 3 },
        stage: 'legs',
        softLeft: 0,
        softTotal: 14,
        dryPatch: undefined,
        cable: { turns: 0, needed: 3 },
      };
    }
    const stage = KING_STAGES.findLast(([from]) => time >= from)?.[1] ?? 'legs';
    cast.game.boss = { ...cast.game.boss!, stage };
    return due(fight, time, before);
  },
};

/** 标题、开门、结账：听音乐进出。 */
export const tavern: Play = {
  seconds: 40,
  from: 5,
  step(cast, time) {
    moveHunter(cast, HERE, true);
    cast.game.mode = time < 20 ? 'title' : 'playing';
    return [];
  },
};
