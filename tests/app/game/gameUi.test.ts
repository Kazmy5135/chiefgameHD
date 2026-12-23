import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { GameEvent, Good, Settlement, SkyState } from '#game';
import { Settings } from '../../../src/game/settings.ts';
import { pressureOf } from '../../../src/app/ui/game/gauge.ts';
import { ledgerRows, verdict } from '../../../src/app/ui/game/ledger.ts';
import { Patience } from '../../../src/app/ui/game/patience.ts';
import { clockTime, money, qualityName, uiText } from '../../../src/app/ui/game/text.ts';
import { bearing } from '../../../src/app/ui/game/waymark.ts';
import { readContent } from '../../../tools/lib/content.ts';

const content = readContent();
const text = content.load('ui/scald_eaves', uiText);
const good = (kind: string, price: number, quality = 1): Good => ({ kind, price, quality, isHeavy: false });

describe('天气表', () => {
  const sky = (changes: Partial<SkyState>): SkyState => ({
    phase: 0,
    stage: 'clear',
    rainIn: 65,
    clearIn: 0,
    duration: 65,
    ...changes,
  });

  it('晴天往上攒，预警扫过红格，下雨泄下来，中间不跳', () => {
    expect(pressureOf(sky({}))).toBeCloseTo(0);
    expect(pressureOf(sky({ rainIn: 5 }))).toBeCloseTo(0.8);
    expect(pressureOf(sky({ stage: 'warning', rainIn: 5 }))).toBeCloseTo(0.8);
    expect(pressureOf(sky({ stage: 'warning', rainIn: 0 }))).toBeCloseTo(1);
    expect(pressureOf(sky({ stage: 'rain', rainIn: 0, clearIn: 25, duration: 25 }))).toBeCloseTo(1);
    expect(pressureOf(sky({ stage: 'rain', rainIn: 0, clearIn: 0, duration: 25 }))).toBeCloseTo(0);
  });
});

describe('账本', () => {
  it('同一样合成一行，单价取平均，贵的在前', () => {
    const rows = ledgerRows([
      good('worm_ring', 88, 0.8),
      good('king_arm', 1248, 0.78),
      good('worm_ring', 110),
    ]);
    expect(rows.map(({ kind, count, sum }) => [kind, count, sum])).toEqual([
      ['king_arm', 1, 1248],
      ['worm_ring', 2, 198],
    ]);
    expect(rows[1].unit).toBe(99);
    expect(rows[1].quality).toBeCloseTo(0.9);
  });

  it('老莫按成绩说话，门合了另说', () => {
    const settled = (outcome: Settlement['outcome'], deaths: number): Settlement => ({
      outcome,
      deaths,
      goods: [],
      total: 0,
      seconds: 600,
    });
    const said = (total: number, deaths = 0): string =>
      verdict(text.verdicts, settled('delivered', deaths), total);
    expect(verdict(text.verdicts, settled('collapsed', 0), 0)).toBe(text.verdicts.late);
    expect(said(1700)).not.toBe(said(1700, 1));
    const totals = [0, 300, 800, 1200, 1700];
    expect(new Set(totals.map((total) => said(total))).size).toBe(totals.length);
  });
});

it('目标在右手边是正的，在背后是半圈', () => {
  const forward = [0, 0, -1] as const;
  expect(bearing(forward, [0, 0, -5])).toBeCloseTo(0);
  expect(bearing(forward, [5, 0, 0])).toBeCloseTo(Math.PI / 2);
  expect(bearing(forward, [-5, 0, 0])).toBeCloseTo(-Math.PI / 2);
  expect(Math.abs(bearing(forward, [0, 0, 5]))).toBeCloseTo(Math.PI);
});

it('钱、时间、成色的写法', () => {
  expect([0, 120, 1248, 1234567].map(money)).toEqual(['0', '120', '1,248', '1,234,567']);
  expect([1122, 59.2, -1].map(clockTime)).toEqual(['18:42', '1:00', '0:00']);
  expect([1, 0.8, 0.5, 0].map((quality) => qualityName(text, quality))).toEqual(
    text.qualities.map(({ name }) => name),
  );
});

it('设置记在本机，被人改坏了就用默认的', () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  } as Storage;
  new Settings(storage).change({ volume: 0.3 });
  expect(new Settings(storage).volume).toBe(0.3);
  store.set('chiefgame.settings', '{"volume":9,"quality":"8k"}');
  expect(new Settings(storage)).toMatchObject({ volume: 0.8, quality: 'high' });
  store.set('chiefgame.settings', '{坏的');
  expect(new Settings(storage).sensitivity).toBe(1);
});

it('连着三锤打在垂着的腕上才提醒，一趟一次', () => {
  const patience = new Patience();
  const blow = (isGuarded: boolean, weapon = 'hammer'): boolean =>
    patience.runsOut({ type: 'hit', weapon, isGuarded } as GameEvent);
  expect([blow(true), blow(true), blow(false), blow(true), blow(true)]).not.toContain(true);
  expect(blow(true, 'hook')).toBe(false);
  expect(blow(true)).toBe(true);
  expect([blow(true), blow(true), blow(true)]).not.toContain(true);
  patience.runsOut({ type: 'restarted' });
  expect([blow(true), blow(true), blow(true)]).toEqual([false, false, true]);
});

it('关卡和货单里用到的编号都有中文', () => {
  const tables = {
    objective: text.objectives,
    line: text.lines,
    nudge: text.lines,
    tip: text.tips,
    good: text.meats,
  };
  const used = content
    .list('play/')
    .flatMap((file) => [
      ...JSON.stringify(content.load(file, z.unknown())).matchAll(
        /"(objective|line|nudge|tip|good)":"(\w+)"/g,
      ),
    ]);
  const missing = used.filter(([, kind, id]) => !(id in tables[kind as keyof typeof tables]));
  expect(missing.map(([, kind, id]) => `${kind} ${id}`)).toEqual([]);
});
