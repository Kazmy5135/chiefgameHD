import type { Random } from '#engine';
import type { BankIndex } from '../config.ts';

export interface Clip {
  readonly buffer: AudioBuffer;
  readonly start: number;
  readonly duration: number;
  readonly isLoop: boolean;
}

/** 载好的素材。一条长带里接着许多段，按名字取其中一段；几个变化轮着来，不连着重复。 */
export class SoundBank {
  private readonly index: BankIndex;
  private readonly buffers: ReadonlyMap<string, AudioBuffer>;
  private readonly random: Random;
  private readonly piles = new Map<string, number[]>();
  private readonly last = new Map<string, number>();

  constructor(index: BankIndex, buffers: ReadonlyMap<string, AudioBuffer>, random: Random) {
    this.index = index;
    this.buffers = buffers;
    this.random = random;
  }

  pick(name: string): Clip {
    const sound = this.index.sounds[name];
    const [start, duration] = sound.clips[this.next(name, sound.clips.length)];
    return { buffer: this.buffers.get(sound.tape)!, start, duration, isLoop: sound.loop };
  }

  /** 像洗牌：一摞抽完再洗，洗完的头一张不和刚才那张一样。 */
  private next(name: string, count: number): number {
    if (count === 1) return 0;
    let pile = this.piles.get(name);
    if (!pile?.length) {
      pile = Array.from({ length: count }, (_, i) => i);
      for (let i = count - 1; i > 0; i--) {
        const j = Math.floor(this.random.next() * (i + 1));
        [pile[i], pile[j]] = [pile[j], pile[i]];
      }
      if (pile.at(-1) === this.last.get(name)) pile.reverse();
      this.piles.set(name, pile);
    }
    const chosen = pile.pop()!;
    this.last.set(name, chosen);
    return chosen;
  }
}

/** 下载并解码全部长带。解码在浏览器自己的线程里，不占主线程。 */
export async function loadTapes(
  context: BaseAudioContext,
  index: BankIndex,
  assetUrl: string,
): Promise<ReadonlyMap<string, AudioBuffer>> {
  const entries = Object.entries(index.tapes).map(async ([name, path]) => {
    const response = await fetch(assetUrl + path);
    if (!response.ok) throw new Error(`声音 ${path} 载不下来：${response.status}`);
    return [name, await context.decodeAudioData(await response.arrayBuffer())] as const;
  });
  return new Map(await Promise.all(entries));
}
