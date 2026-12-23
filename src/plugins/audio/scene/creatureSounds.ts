import { type Entity, Transform, type World } from '#engine';
import type { GameEvent } from '#game';
import type { CreatureVoice, CueList } from '../config.ts';
import type { Playing, Voices } from '../mix/voices.ts';

type CreatureEvent = Extract<GameEvent, { type: 'creature' }>;

/** 一只怪正在出的声：跟着它走，换状态时该停的停。 */
interface Throat {
  readonly height: number;
  cries: Playing[];
  /** 还没轮到响的，换了状态就作废。 */
  waiting: Playing[];
  loop: Playing | undefined;
}

/** 落脚轻的一步比重的一步小多少，分贝。 */
const SOFT_STEP = -9;

/** 怪的声音：换状态、动作信号、落脚，照 content/audio/creatures.json 响。 */
export class CreatureSounds {
  private readonly voices: Voices;
  private readonly table: Readonly<Record<string, CreatureVoice>>;
  private readonly throats = new Map<Entity, Throat>();

  constructor(voices: Voices, table: Readonly<Record<string, CreatureVoice>>) {
    this.voices = voices;
    this.table = table;
  }

  hear({ entity, creature, event, name, position, strength }: CreatureEvent): void {
    const voice = this.table[creature];
    if (!voice) return;
    if (event === 'footfall') {
      if (voice.footfall) this.voices.play(voice.footfall, { position, gain: SOFT_STEP * (1 - strength) });
      return;
    }
    const throat = this.throatOf(entity, voice);
    if (event === 'signal') {
      this.cry(throat, voice.signals[name], position);
      return;
    }
    for (const playing of throat.waiting) playing.cancel();
    throat.waiting = [];
    throat.loop?.stop(0.25);
    throat.loop = undefined;
    this.cry(throat, voice.states[name], position);
    const loop = voice.loops[name];
    if (loop) throat.loop = this.voices.play(loop, { position: raised(position, voice.height) });
  }

  /** 每帧：声音跟着怪走；怪没了，声音也收掉。 */
  update(world: World): void {
    for (const [entity, throat] of this.throats) {
      const position = world.get(entity, Transform)?.position;
      if (!position) {
        this.hush(entity, throat);
        continue;
      }
      throat.cries = throat.cries.filter(({ isOver }) => !isOver);
      const mouth = raised(position, throat.height);
      for (const playing of throat.cries) playing.move(mouth);
      throat.loop?.move(mouth);
    }
  }

  stop(): void {
    for (const [entity, throat] of this.throats) this.hush(entity, throat);
  }

  private cry(throat: Throat, list: CueList | undefined, at: ArrayLike<number>): void {
    for (const { cue, after, gain } of list ?? []) {
      const playing = this.voices.play(cue, { position: raised(at, throat.height), after, gain });
      if (!playing) continue;
      throat.cries.push(playing);
      if (after > 0) throat.waiting.push(playing);
    }
  }

  private throatOf(entity: Entity, { height }: CreatureVoice): Throat {
    const known = this.throats.get(entity);
    if (known) return known;
    const throat: Throat = { height, cries: [], waiting: [], loop: undefined };
    this.throats.set(entity, throat);
    return throat;
  }

  private hush(entity: Entity, { cries, loop }: Throat): void {
    for (const playing of cries) playing.stop();
    loop?.stop();
    this.throats.delete(entity);
  }
}

function raised(position: ArrayLike<number>, height: number): readonly [number, number, number] {
  return [position[0], position[1] + height, position[2]];
}
