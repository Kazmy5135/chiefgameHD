import type { GameEvent, GameState, Surface } from '#game';
import type { CreatureVoice } from '../config.ts';
import type { Playing, Voices } from '../mix/voices.ts';

type EventOf<T extends GameEvent['type']> = Extract<GameEvent, { type: T }>;

const STEPS: Readonly<Record<Surface, string>> = {
  wood: 'step_wood',
  metal: 'step_iron',
  stone: 'step_stone',
  mud: 'step_water',
  water: 'step_water',
  flesh: 'step_wood',
  shell: 'step_iron',
};
/** 砸在台面、柱子、石头上。 */
const CLANGS: Readonly<Record<Surface, string>> = {
  wood: 'hit_ground',
  metal: 'hit_iron',
  stone: 'hit_stone',
  mud: 'hit_mud',
  water: 'hit_mud',
  flesh: 'hit_flesh',
  shell: 'hit_iron',
};
/** 一件事一声，在它发生的地方响。 */
const SIMPLE: Partial<Readonly<Record<GameEvent['type'], string>>> = {
  started: 'gate_open',
  fell_in: 'fall_in',
  climbed_out: 'step_water',
  down: 'downed',
  respawned: 'respawn',
  lifted: 'lift',
  dropped: 'put_down',
  spoiled: 'spoil',
  valve: 'valve_turn',
};
const RUN_GAIN = 3;
const LADEN_GAIN = 2;

/** 这几种怪的甲是角质的，其余的壳是铁。 */
const HORNED = new Set(['eaves_sovereign', 'false_eaves']);
/** 老汽包和旧王的大招、怪扔人，砸在身上更重。 */
const HEAVY_DAMAGE = 24;
const HEAVY_GAIN = 3;

/** 人的声音：事件来一条响一声；链子和蓄力跟着状态一直响。 */
export class HunterSounds {
  private readonly voices: Voices;
  private readonly creatures: Readonly<Record<string, CreatureVoice>>;
  private chain: Playing | undefined;
  private charge: Playing | undefined;

  constructor(voices: Voices, creatures: Readonly<Record<string, CreatureVoice>>) {
    this.voices = voices;
    this.creatures = creatures;
  }

  hear(event: GameEvent): void {
    const { voices } = this;
    switch (event.type) {
      case 'footstep':
        return this.step(event);
      case 'whoosh':
        voices.play(event.isHeavy ? 'hammer_heavy_swing' : 'hammer_swing', { position: event.position });
        return;
      case 'hit':
        return this.hit(event);
      case 'clang':
        voices.play(CLANGS[event.surface], { position: event.position });
        if (event.isHeavy) voices.play('hammer_slam', { position: event.position });
        return;
      case 'hook':
        return this.hook(event);
      case 'hurt':
        return this.hurt(event);
      case 'action':
        if (event.name === 'roll') voices.play('roll', { position: event.position });
        return;
      case 'cut':
        voices.play(event.isDone ? 'cut_through' : 'cut', { position: event.position });
        return;
      default:
        return this.hearRest(event);
    }
  }

  /** 每帧：链子跟着钩尖，蓄力跟着人。 */
  update({ hunter: { hook, action, position } }: GameState): void {
    const isRunning = hook.phase === 'flying' || hook.phase === 'returning';
    if (isRunning) (this.chain ??= this.voices.play('chain_run', { position: hook.tip }))?.move(hook.tip);
    else this.chain = silence(this.chain);
    if (action.name === 'charge') this.charge ??= this.voices.play('hammer_charge', { position });
    else this.charge = silence(this.charge);
  }

  stop(): void {
    this.chain = silence(this.chain);
    this.charge = silence(this.charge);
  }

  private hearRest(event: GameEvent): void {
    const { voices } = this;
    const simple = SIMPLE[event.type];
    if (simple !== undefined) {
      voices.play(simple, 'position' in event ? { position: event.position } : {});
      return;
    }
    if (event.type === 'gained' && !event.good.isHeavy) voices.play('pick_up', { position: event.position });
    if (event.type === 'cable') this.cable(event);
    if (event.type === 'settled') this.settle(event);
  }

  /** 绕一圈响一声；绕够了，钢缆绷直。 */
  private cable({ turn, turns, position }: EventOf<'cable'>): void {
    this.voices.play('cable_wrap', { position });
    if (turn === turns) this.voices.play('chain_taut', { position, after: 1.1, gain: 4 });
  }

  /** 老莫一样一样往账本上按，最后把钱拍在桌上。 */
  private settle({ settlement: { goods } }: EventOf<'settled'>): void {
    goods.forEach((_, i) => this.voices.play('ledger_stamp', { after: 0.6 + i * 0.45 }));
    if (goods.length > 0) this.voices.play('coins', { after: 1 + goods.length * 0.45 });
  }

  private step({ position, surface, isRunning, isLaden }: EventOf<'footstep'>): void {
    const gain = (isRunning ? RUN_GAIN : 0) + (isLaden ? LADEN_GAIN : 0);
    this.voices.play(STEPS[surface], { position, gain });
    if (isLaden) this.voices.play('load_creak', { position, after: 0.06 });
  }

  private hit(event: EventOf<'hit'>): void {
    const { voices } = this;
    const { weapon, creature, surface, isWeakSpot, position } = event;
    if (weapon === 'hook') return;
    if (weapon === 'smash') voices.play('hammer_slam', { position });
    const armour = HORNED.has(creature) ? 'hit_keratin' : 'hit_iron';
    voices.play(surface === 'flesh' ? 'hit_flesh' : armour, { position, gain: isWeakSpot ? 3 : 0 });
    if (isWeakSpot) voices.play('weak_spot', { position });
    const cry = this.creatures[creature]?.hurt;
    if (cry && !event.isKill) voices.play(cry, { position, after: 0.07 });
  }

  private hook({ step, position, target }: EventOf<'hook'>): void {
    const { voices } = this;
    if (step === 'thrown') voices.play('hook_throw', { position });
    if (step === 'missed') voices.play('hook_miss', { position });
    if (step === 'returned') voices.play('chain_return', { position });
    if (step !== 'latched') return;
    voices.play(target === undefined ? 'hook_bite_iron' : 'hook_bite_flesh', { position });
    voices.play('chain_taut', { position, after: 0.12 });
  }

  private hurt({ kind, damage, position }: EventOf<'hurt'>): void {
    if (kind === 'scald') this.voices.play('scald', { position });
    else if (kind !== 'drown')
      this.voices.play('hurt', { position, gain: damage >= HEAVY_DAMAGE ? HEAVY_GAIN : 0 });
  }
}

function silence(playing: Playing | undefined): undefined {
  playing?.stop(0.12);
  return undefined;
}
