import type { Random, World } from '#engine';
import type { GameEvent, GameState } from '#game';
import type { AudioConfig } from './config.ts';
import { SoundBank } from './mix/bank.ts';
import { Desk, type Volumes } from './mix/desk.ts';
import { Voices } from './mix/voices.ts';
import { CreatureSounds } from './scene/creatureSounds.ts';
import { HunterSounds } from './scene/hunterSounds.ts';
import { Music } from './scene/music.ts';
import { WeatherSounds } from './scene/weatherSounds.ts';

/** 耳朵不在镜头上，在镜头和人之间：偏向人，近处的东西才有远近。 */
const EAR_TO_HUNTER = 0.55;
const EAR_HEIGHT = 1.6;
/** 当成混响用的两段素材。 */
const ROOMS = { reverb: 'space_open', drum: 'space_drum' };

export interface Moment {
  readonly world: World;
  readonly game: GameState;
  readonly events: readonly GameEvent[];
  readonly water: number;
  readonly phase: number;
  readonly period: number;
  /** 过了多少真实时间，秒。 */
  readonly elapsed: number;
}

/** 一整场的声音。给什么 AudioContext 就响在哪里，离线渲染查混音时也用它。 */
export class AudioScene {
  readonly voices: Voices;
  private readonly desk: Desk;
  private readonly weather: WeatherSounds;
  private readonly hunter: HunterSounds;
  private readonly creatures: CreatureSounds;
  private readonly music: Music;

  constructor(
    context: BaseAudioContext,
    config: AudioConfig,
    tapes: ReadonlyMap<string, AudioBuffer>,
    random: Random,
  ) {
    const bank = new SoundBank(config.bank, tapes, random);
    const rooms = Object.fromEntries(
      Object.entries(ROOMS).map(([name, sound]) => [name, cutOut(context, bank, sound)]),
    ) as Record<keyof typeof ROOMS, AudioBuffer>;
    this.desk = new Desk(context, rooms);
    this.voices = new Voices(this.desk, bank, config.cues, random);
    this.weather = new WeatherSounds(this.desk, bank, this.voices, config.soundscape, random);
    this.hunter = new HunterSounds(this.voices, config.creatures);
    this.creatures = new CreatureSounds(this.voices, config.creatures);
    this.music = new Music(this.desk, bank, config.music);
  }

  setVolumes(volumes: Volumes): void {
    this.desk.setVolumes(volumes);
  }

  update({ world, game, events, water, phase, period, elapsed }: Moment): void {
    const { hunter, camera, mode } = game;
    const feet = hunter.position;
    const ear = camera.position.map(
      (value, axis) => value + (feet[axis] + (axis === 1 ? EAR_HEIGHT : 0) - value) * EAR_TO_HUNTER,
    );
    this.voices.listen(ear, camera.forward);
    for (const event of events) this.hear(event);
    this.desk.setPaused(mode === 'paused');
    if (mode !== 'paused') {
      const { isSheltered } = hunter;
      this.weather.update({ feet, isSheltered, water, phase, period }, elapsed);
      this.creatures.update(world);
    }
    this.hunter.update(game);
    this.music.update(game);
  }

  /** 离开这一局：全停。 */
  stop(): void {
    this.weather.stop();
    this.hunter.stop();
    this.creatures.stop();
    this.music.stop();
    this.voices.stopAll();
  }

  private hear(event: GameEvent): void {
    if (event.type === 'restarted') this.stop();
    if (event.type === 'boss') {
      if (event.phase === 'woken') this.music.setKingAwake(true);
      if (event.phase === 'dead') this.music.setKingAwake(false);
    }
    if (event.type === 'creature') this.creatures.hear(event);
    else this.hunter.hear(event);
  }
}

/** 混响要单独一段，从长带里抄出来。 */
function cutOut(context: BaseAudioContext, bank: SoundBank, name: string): AudioBuffer {
  const { buffer, start, duration } = bank.pick(name);
  const [from, length] = [start, duration].map((seconds) => Math.round(seconds * buffer.sampleRate));
  const room = context.createBuffer(buffer.numberOfChannels, length, buffer.sampleRate);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++)
    room.copyToChannel(buffer.getChannelData(channel).slice(from, from + length), channel);
  return room;
}
