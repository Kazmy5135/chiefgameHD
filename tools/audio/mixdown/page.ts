/** 在网页里把一段剧本离线混成一条声音。跑的是游戏里那份 AudioScene，只是喇叭换成了缓冲。 */
import { Random, Transform, Weather, World } from '../../../src/engine/index.ts';
import { weatherCycleSchema } from '../../../src/engine/weather/weather.ts';
import { openContent } from '../../../src/app/bundle.ts';
import { AudioScene } from '../../../src/plugins/audio/audioScene.ts';
import { loadAudioConfig } from '../../../src/plugins/audio/config.ts';
import { loadTapes } from '../../../src/plugins/audio/mix/bank.ts';
import { PLAYS } from './plays.ts';
import { type Cast, createGame } from './stage.ts';

const SAMPLE_RATE = 48000;
/** 一秒更新多少次，和游戏差不多。 */
const FRAMES = 60;

export interface Mixdown {
  /** 左右声道的 16 位采样，base64。 */
  readonly pcm: string;
  /** 每次更新主线程花的毫秒：平均、第 99 百分位、最长。 */
  readonly cost: { readonly mean: number; readonly p99: number; readonly worst: number };
  readonly mostVoices: number;
}

declare global {
  interface Window {
    mixdown(name: string): Promise<Mixdown>;
    plays: string[];
  }
}

window.plays = Object.keys(PLAYS);
window.mixdown = async (name) => {
  const play = PLAYS[name];
  const content = openContent();
  const config = loadAudioConfig(content);
  const context = new OfflineAudioContext(2, play.seconds * SAMPLE_RATE, SAMPLE_RATE);
  const tapes = await loadTapes(context, config.bank, '/assets/');
  const scene = new AudioScene(context, config, tapes, new Random(1));
  scene.setVolumes({ master: 1, music: 1, effects: 1 });

  const world = new World();
  const weather = new Weather(content.load('weather/scald_cycle', weatherCycleSchema));
  const summon: Cast['summon'] = (position) => {
    const entity = world.create();
    const [rotation, scale] = [new Float32Array([0, 0, 0, 1]), new Float32Array([1, 1, 1])];
    world.set(entity, Transform, { position: new Float32Array(position), rotation, scale });
    return entity;
  };
  const cast: Cast = { game: createGame(world.create()), summon };

  const costs: number[] = [];
  let mostVoices = 0;
  const advance = (time: number, before: number): void => {
    const events = play.step(cast, time, before);
    const phase = weather.phase(play.from + (play.holdsWeather ? 0 : time));
    const { period } = weather;
    const started = performance.now();
    scene.update({ world, game: cast.game, events, water: 0, phase, period, elapsed: 1 / FRAMES });
    costs.push(performance.now() - started);
    mostVoices = Math.max(mostVoices, scene.voices.count);
  };
  advance(0, -1);
  const steps = Array.from({ length: play.seconds * FRAMES - 1 }, async (_, i) => {
    await context.suspend((i + 1) / FRAMES);
    advance((i + 1) / FRAMES, i / FRAMES);
    void context.resume();
  });
  // 哪一步出错马上报，不然会一直停在那里
  const failed = Promise.all(steps).then(() => new Promise<never>(() => {}));
  const rendered = await Promise.race([context.startRendering(), failed]);
  costs.sort((a, b) => a - b);
  const mean = costs.reduce((sum, cost) => sum + cost, 0) / costs.length;
  const p99 = costs[Math.floor(costs.length * 0.99)];
  return { pcm: encode(rendered), cost: { mean, p99, worst: costs.at(-1)! }, mostVoices };
};

function encode(buffer: AudioBuffer): string {
  const [left, right] = [buffer.getChannelData(0), buffer.getChannelData(1)];
  const samples = new Int16Array(buffer.length * 2);
  left.forEach((value, i) => {
    samples[i * 2] = Math.round(Math.min(Math.max(value, -1), 1) * 32767);
    samples[i * 2 + 1] = Math.round(Math.min(Math.max(right[i], -1), 1) * 32767);
  });
  const bytes = new Uint8Array(samples.buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}
