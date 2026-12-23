/** 混音检查用的假一局：没有画面，按剧本改状态、发事件。 */
import type { Entity } from '../../../src/engine/index.ts';
import type { GameEvent, GameState } from '../../../src/game/index.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
export type Point = [number, number, number];

export interface Cast {
  /** 每一步改它，声音照着读。 */
  readonly game: Omit<Mutable<GameState>, 'hunter'> & { hunter: Mutable<GameState['hunter']> };
  /** 造一只怪，返回实体。 */
  readonly summon: (position: Point) => Entity;
}

export interface Play {
  readonly seconds: number;
  /** 从一轮天气的第几秒开始。 */
  readonly from: number;
  /** 天气停在这一秒不走。 */
  readonly holdsWeather?: boolean;
  /** 走到 time 时改状态，返回这一步发生的事。 */
  step(cast: Cast, time: number, before: number): GameEvent[];
}

/** 一条条事件，写在第几秒。 */
export type Script = readonly (readonly [time: number, event: GameEvent])[];

export function due(script: Script, time: number, before: number): GameEvent[] {
  return script.filter(([at]) => at > before && at <= time).map(([, event]) => event);
}

export function createGame(entity: Entity): Cast['game'] {
  const at: Point = [5, 0.5, 13.5];
  const hunter: GameState['hunter'] = {
    entity,
    position: at,
    velocity: [0, 0, 0],
    facing: 0,
    aim: { yaw: 0, pitch: 0 },
    health: 150,
    healthMax: 150,
    locomotion: { gait: 'walk', speed: 3, right: 0, forward: 3, isWading: false, isGrounded: true },
    action: { name: 'none', id: 0, elapsed: 0 },
    work: undefined,
    isHeld: false,
    lookAt: undefined,
    charge: 0,
    hook: { phase: 'idle', tip: at, target: undefined, canReach: false, cooldown: 0, cooldownTotal: 4 },
    fatigue: 0,
    carrying: undefined,
    isScalded: false,
    isSheltered: false,
    isInvulnerable: false,
  };
  return {
    mode: 'playing',
    stage: 'walkway',
    objective: '',
    waypoint: undefined,
    timeLeft: 1200,
    elapsed: 0,
    deaths: 0,
    goods: [],
    money: 0,
    hunter,
    boss: undefined,
    sky: { phase: 0, stage: 'clear', rainIn: 0, clearIn: 0, duration: 65 },
    prompt: undefined,
    settlement: undefined,
    camera: { position: [at[0], at[1] + 2.4, at[2] + 3.4], forward: [0, -0.1, -1] },
    timeScale: 1,
  };
}

export function moveHunter({ game }: Cast, position: Point, isSheltered: boolean): void {
  Object.assign(game.hunter, { position, isSheltered });
  const [x, y, z] = position;
  game.camera = { position: [x, y + 2.4, z + 3.4], forward: [0, -0.1, -1] };
}
