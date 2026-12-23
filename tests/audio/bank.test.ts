import { describe, expect, it } from 'vitest';
import { Random } from '../../src/engine/core/random.ts';
import type { BankIndex } from '../../src/plugins/audio/config.ts';
import { SoundBank } from '../../src/plugins/audio/mix/bank.ts';

const clips: [number, number][] = [0, 1, 2, 3].map((start) => [start, 0.5]);
const index: BankIndex = {
  tapes: { hunter: 'audio/hunter.ogg' },
  sounds: {
    step: { tape: 'hunter', loop: false, clips },
    one: { tape: 'hunter', loop: true, clips: [[7, 2]] },
  },
};

describe('挑哪一段放', () => {
  const bank = new SoundBank(index, new Map([['hunter', {} as AudioBuffer]]), new Random(3));

  it('不连着重复，几个变化用得一样多', () => {
    const picked = Array.from({ length: 400 }, () => bank.pick('step').start);
    picked.slice(1).forEach((start, i) => expect(start).not.toBe(picked[i]));
    for (const [start] of clips) expect(picked.filter((one) => one === start)).toHaveLength(100);
  });

  it('只有一段的每次都是它', () => {
    expect(bank.pick('one')).toMatchObject({ start: 7, duration: 2, isLoop: true });
  });
});
