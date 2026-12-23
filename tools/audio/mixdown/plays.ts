/** 几段剧本，各查混音的一面。 */
import type { GameEvent, Surface } from '../../../src/game/index.ts';
import { creatures, king, tavern } from './foes.ts';
import { type Cast, due, moveHunter, type Play, type Point, type Script } from './stage.ts';

const STEP_SECONDS = 0.5;

/** 每半秒一步。 */
function steps(from: number, to: number, position: Point, surface: Surface, isRunning = false): Script {
  const count = Math.round((to - from) / STEP_SECONDS);
  return Array.from({ length: count }, (_, i) => [
    from + i * STEP_SECONDS,
    { type: 'footstep', position, surface, isRunning, isLaden: false },
  ]);
}

const WALKWAY: Point = [6, 0.5, 5];
const SHED: Point = [14.6, 0.5, -7.6];
const BELLY: Point = [14.5, 0.33, -28];
const AHEAD: Point = [6, 1, 2];

/** 一整轮天气，不打不闹：露天走，68 秒进棚，76 秒进锅炉肚子，86 秒出来。 */
const weather: Play = {
  seconds: 104,
  from: 0,
  step(cast, time, before) {
    if (time < 71) moveHunter(cast, WALKWAY, false);
    else if (time < 78) moveHunter(cast, SHED, true);
    else if (time < 86) moveHunter(cast, BELLY, true);
    else moveHunter(cast, WALKWAY, false);
    return due(steps(20, 24, WALKWAY, 'wood'), time, before);
  },
};

const hit = (
  creature: string,
  surface: 'shell' | 'flesh',
  weapon: 'hammer' | 'smash' = 'hammer',
): GameEvent => ({
  type: 'hit',
  weapon,
  target: 0 as never,
  creature,
  part: 'body',
  position: AHEAD,
  direction: [0, 0, -1],
  damage: 52,
  surface,
  power: weapon === 'smash' ? 1 : 0,
  limb: undefined,
  isWeakSpot: weapon === 'smash',
  isGuarded: false,
  isKill: false,
  hitStop: 0.06,
});
const at = (type: 'down' | 'respawned' | 'fell_in'): GameEvent => ({ type, position: WALKWAY });
const good = { kind: 'crab_fat', quality: 1, price: 40, isHeavy: false };
const arm = { ...good, kind: 'king_arm', isHeavy: true };
const hurt = (kind: string, damage: number): GameEvent => ({
  type: 'hurt',
  kind,
  source: undefined,
  damage,
  health: 80,
  position: WALKWAY,
  direction: [0, 0, 1],
});

/** 人能发出的每一种声音，从头到尾过一遍，天气停在晴天第 30 秒。 */
const HUNTER: Script = [
  [0.5, { type: 'started' }],
  ...steps(6, 8, WALKWAY, 'wood'),
  ...steps(8, 10, WALKWAY, 'metal'),
  ...steps(10, 12, WALKWAY, 'stone'),
  ...steps(12, 14, WALKWAY, 'water', true),
  ...(['kettle_crab', 'false_eaves'] as const).flatMap((creature, i): Script => [
    [15 + i * 3, { type: 'whoosh', isHeavy: false, position: WALKWAY }],
    [15.15 + i * 3, hit(creature, 'shell')],
    [16 + i * 3, { type: 'whoosh', isHeavy: false, position: WALKWAY }],
    [16.15 + i * 3, hit(creature, 'flesh')],
    [17 + i * 3, { type: 'whoosh', isHeavy: true, position: WALKWAY }],
    [17.25 + i * 3, hit(creature, 'flesh', 'smash')],
  ]),
  [21, { type: 'clang', position: AHEAD, direction: [0, 0, 1], surface: 'wood', power: 0 }],
  [22, { type: 'clang', position: AHEAD, direction: [0, 0, 1], surface: 'stone', power: 1 }],
  [23, { type: 'hook', step: 'thrown', position: WALKWAY, target: undefined }],
  [23.5, { type: 'hook', step: 'latched', position: AHEAD, target: 0 as never }],
  [25, { type: 'hook', step: 'returned', position: WALKWAY, target: undefined }],
  [26.5, { type: 'hook', step: 'missed', position: AHEAD, target: undefined }],
  [28, { type: 'action', name: 'roll', position: WALKWAY }],
  [29, hurt('slam', 30)],
  [30, hurt('snap', 14)],
  [31, hurt('scald', 4)],
  [31.5, hurt('scald', 4)],
  [32.9, { type: 'charged', position: WALKWAY }],
  [33, { type: 'cut', position: AHEAD, isDone: false }],
  [34, { type: 'cut', position: AHEAD, isDone: true }],
  [35.5, { type: 'gained', good, position: AHEAD }],
  [36.5, { type: 'lifted', good: arm, position: AHEAD }],
  [38, { type: 'footstep', position: WALKWAY, surface: 'wood', isRunning: false, isLaden: true }],
  [39, { type: 'dropped', good: arm, position: AHEAD }],
  [40, { type: 'spoiled', good: arm, position: WALKWAY }],
  [41.5, { type: 'valve', name: 'main', position: AHEAD }],
  [43, { type: 'cable', turn: 1, turns: 3, position: AHEAD }],
  [44.5, { type: 'cable', turn: 3, turns: 3, position: AHEAD }],
  [45.6, { type: 'taut', position: AHEAD }],
  [47, at('fell_in')],
  [49, at('down')],
  [52, at('respawned')],
];

const hunter: Play = {
  seconds: 56,
  from: 30,
  holdsWeather: true,
  step(cast, time, before) {
    moveHunter(cast, WALKWAY, false);
    const isFlying = time > 23 && time < 23.5;
    cast.game.hunter.hook = { ...cast.game.hunter.hook, phase: isFlying ? 'flying' : 'idle', tip: AHEAD };
    const isCharging = time > 32 && time < 33;
    const name = isCharging ? 'charge' : 'none';
    cast.game.hunter.action = { name, id: 0, elapsed: 0 };
    return due(HUNTER, time, before);
  },
};

export const PLAYS: Readonly<Record<string, Play>> = { weather, hunter, creatures, king, tavern };
export type { Cast };
