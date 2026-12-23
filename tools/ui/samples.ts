/** 界面预览用的假数据：每种要看的画面一份。 */
import type { BossState, GameEvent, GameState, Good, HunterState, Settlement, SkyState } from '#game';

const NOWHERE = [0, 0, 0] as const;

const HUNTER: HunterState = {
  entity: 1,
  position: NOWHERE,
  velocity: NOWHERE,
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
  hook: { phase: 'idle', tip: NOWHERE, target: undefined, canReach: false, cooldown: 0, cooldownTotal: 4 },
  fatigue: 0,
  carrying: undefined,
  isScalded: false,
  isSheltered: false,
  isInvulnerable: false,
};
const CLEAR: SkyState = { phase: 27, stage: 'clear', rainIn: 38, clearIn: 0, duration: 65 };
const RAIN: SkyState = { phase: 73, stage: 'rain', rainIn: 0, clearIn: 17, duration: 25 };
const KING: BossState = {
  entity: 2,
  health: 1530,
  healthMax: 2400,
  limbs: { severed: 2, needed: 2 },
  stage: 'soft',
  softLeft: 11.2,
  softTotal: 18,
  cable: { turns: 3, needed: 3 },
  dryPatch: undefined,
};

export const PLAYING: GameState = {
  mode: 'playing',
  stage: 'walkway',
  objective: 'enter',
  waypoint: [30, 0, -30],
  timeLeft: 1122,
  elapsed: 78,
  deaths: 0,
  goods: [],
  money: 0,
  hunter: HUNTER,
  boss: undefined,
  sky: CLEAR,
  prompt: undefined,
  settlement: undefined,
  camera: { position: NOWHERE, forward: [0, 0, -1] },
  timeScale: 1,
};

const good = (kind: string, price: number, quality = 1): Good => ({
  kind,
  price,
  quality,
  isHeavy: kind === 'king_arm',
});

export interface Sample {
  readonly state: GameState;
  readonly events?: readonly GameEvent[];
}

const hurtFrom = (x: number, z: number): GameEvent => ({
  type: 'hurt',
  kind: 'sweep',
  source: undefined,
  damage: 20,
  health: 60,
  position: NOWHERE,
  direction: [-x, 0, -z],
});

const BATTLES = {
  calm: { state: PLAYING, events: [{ type: 'line', id: 'enter' }] },
  warning: {
    state: {
      ...PLAYING,
      objective: 'shelter',
      hunter: { ...HUNTER, health: 118 },
      sky: { ...CLEAR, stage: 'warning', rainIn: 3.4 },
    },
    events: [{ type: 'tip', id: 'shelter' }],
  },
  rain: {
    state: {
      ...PLAYING,
      objective: 'shelter',
      hunter: { ...HUNTER, health: 61, isScalded: true, hook: { ...HUNTER.hook, cooldown: 2.6 } },
      sky: RAIN,
    },
    events: [hurtFrom(-1, 0.3)],
  },
  carve: {
    state: {
      ...PLAYING,
      objective: 'reach_king',
      hunter: { ...HUNTER, health: 132, hook: { ...HUNTER.hook, canReach: true } },
      prompt: { verb: 'carve', progress: 0.62, position: NOWHERE },
    },
    events: [
      { type: 'tip', id: 'carve' },
      { type: 'gained', good: good('crab_fat', 120), position: NOWHERE },
    ],
  },
  legs: {
    state: {
      ...PLAYING,
      objective: 'break_legs',
      hunter: { ...HUNTER, health: 104, charge: 0.7 },
      boss: { ...KING, stage: 'legs', health: 2400, softLeft: 0, limbs: { severed: 1, needed: 2 } },
    },
    events: [{ type: 'line', id: 'wait_slam' }, hurtFrom(1, 0.4)],
  },
  king: {
    state: {
      ...PLAYING,
      objective: 'hit_crown',
      timeLeft: 512,
      hunter: { ...HUNTER, health: 38, isSheltered: true },
      sky: { ...RAIN, clearIn: 8 },
      boss: KING,
    },
    events: [hurtFrom(0.4, -1)],
  },
  dead: {
    state: { ...PLAYING, objective: 'lift_arm', boss: { ...KING, stage: 'dying', health: 0, softLeft: 0 } },
  },
  carry: {
    state: {
      ...PLAYING,
      objective: 'carry_home',
      timeLeft: 141,
      hunter: { ...HUNTER, health: 96, carrying: good('king_arm', 1248, 0.78) },
      prompt: { verb: 'drop', progress: undefined, position: NOWHERE },
    },
  },
  down: {
    state: { ...PLAYING, hunter: { ...HUNTER, health: 0 } },
    events: [
      { type: 'dropped', good: good('king_arm', 1248, 0.78), position: NOWHERE },
      { type: 'down', position: NOWHERE },
    ],
  },
  paused: { state: { ...PLAYING, mode: 'paused' } },
} satisfies Record<string, Sample>;

const SCRAPS = [
  ...Array.from({ length: 4 }, () => good('crab_fat', 120)),
  good('lamp_oil', 90, 0.97),
  good('worm_ring', 88, 0.8),
  good('worm_ring', 110),
];
const EVERYTHING = [
  good('king_arm', 1600),
  ...['king_scrap', 'rivet_bite', 'eaves_slice', 'catcher_skirt', 'stoker_shoulder'].map((kind) =>
    good(kind, 100),
  ),
  ...SCRAPS,
];

const settled = (settlement: Omit<Settlement, 'total'>): Sample => {
  const total = settlement.goods.reduce((sum, { price }) => sum + price, 0);
  return { state: { ...PLAYING, mode: 'settled', settlement: { ...settlement, total } } };
};

export const SAMPLES: Readonly<Record<string, Sample>> = {
  title: { state: { ...PLAYING, mode: 'title' } },
  ...BATTLES,
  good: settled({
    outcome: 'delivered',
    goods: [good('king_arm', 1248, 0.78), ...SCRAPS],
    deaths: 1,
    seconds: 803,
  }),
  full: settled({ outcome: 'delivered', goods: EVERYTHING, deaths: 0, seconds: 911 }),
  late: settled({ outcome: 'collapsed', goods: [], deaths: 3, seconds: 1200 }),
};
