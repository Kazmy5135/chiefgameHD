import { globSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { ContentLibrary, Emitter } from '../../../src/engine/index.ts';
import { EffectLibrary } from '../../../src/plugins/vfx/effects/effectLibrary.ts';
import type { AppearanceKind } from '../../../src/plugins/vfx/effects/appearanceSchema.ts';
import { BLOCK_SIZE } from '../../../src/plugins/vfx/emitters/blockAllocator.ts';
import { FOOTINGS, type FootingKind } from '../../../src/plugins/vfx/emitters/footing.ts';
import { peakPopulation } from '../../../src/plugins/vfx/emitters/emissionClock.ts';
import { atmosphereSchema } from '../../../src/plugins/vfx/fog/atmosphere.ts';
import { VFX_QUALITY } from '../../../src/plugins/vfx/quality.ts';
import { loadFlipbooks } from '../../../src/plugins/vfx/textures/flipbook.ts';

const files = globSync('content/{effects,prefabs/vfx}/**/*.json').map((file): [string, unknown] => [
  file.replaceAll('\\', '/').replace(/^content\/|\.json$/g, ''),
  JSON.parse(readFileSync(file, 'utf8')),
]);
const content = new ContentLibrary(new Map(files));

it('全部特效配置都能读，引用都找得到', () => {
  const library = new EffectLibrary(content);
  const books = new Set(loadFlipbooks(content).map(({ path }) => path));
  for (const { name, appearance } of library.layers) {
    if (appearance.kind === 'smoke') expect(books, name).toContain(appearance.flipbook);
  }
});

/** 汽怕重叠绘制，限得最紧；浮尘只有一两个像素大。 */
const POPULATION_LIMITS: Partial<Record<AppearanceKind, number>> = { smoke: 512, mote: 4096 };

it('单层的粒子数不过分', () => {
  for (const { name, emission, appearance } of new EffectLibrary(content).layers) {
    const limit = POPULATION_LIMITS[appearance.kind] ?? 1024;
    expect(peakPopulation(emission, 1), name).toBeLessThanOrEqual(limit);
  }
});

it('没有没人用的部件', () => {
  const used = files.map(([, data]) => JSON.stringify(data)).join();
  for (const path of [...content.list('effects/motions/'), ...content.list('effects/appearances/')]) {
    expect(used, path).toContain(`"${path}"`);
  }
});

it('空气配置能读', () => {
  for (const path of content.list('effects/atmosphere/')) content.load(path, atmosphereSchema);
});

/** 一场混战里同时在播的。 */
const BATTLE = [
  ...['pressure_burst', 'ink_burst', 'severed_limb', 'creature_deflate_large'],
  ...[
    'ink_jet',
    'body_splash',
    'stump_bleed',
    'hot_ash',
    'ground_hit_large',
    'crab_shell_steam',
    'water_jet',
  ],
  // 单人玩法：砸着一下，拖着一只，身上冒着汽
  ...['hammer_slam', 'hit_flesh_heavy', 'hit_iron', 'chain_shake', 'drag_scrape'],
  ...['soak_steam', 'soak_steam', 'wade_splash', 'roll_splash'],
  ...['steam_attack', 'coal_spit', 'creature_deflate', 'rust_sparks'].flatMap((name) => [name, name, name]),
].map((name) => ({ effect: `effects/${name}`, rate: 1 }));

it.each(Object.entries(VFX_QUALITY))('%s 档装得下整个场景加一场混战', (_, quality) => {
  const library = new EffectLibrary(content);
  const placed = z
    .object({ children: z.array(z.object({ components: z.object({ Emitter: Emitter.schema.optional() }) })) })
    .parse(new Map(files).get('prefabs/vfx/scald_eaves'))
    .children.flatMap(({ components }) => components.Emitter ?? []);
  const slotsOn = (footing: FootingKind, { effect, rate }: { effect: string; rate: number }): number =>
    library
      .effect(effect)
      .layers.filter(({ emission: { ground } }) => ground?.includes(footing) ?? true)
      .map(({ emission }) => peakPopulation(emission, Math.max(1, rate) * quality.particleDensity))
      .reduce((sum, population) => sum + Math.ceil(population / BLOCK_SIZE) * BLOCK_SIZE, 0);
  // 看脚下的层，一处只有一种材质在喷，按最费的那种算
  const slots = [...placed, ...BATTLE].map((emitter) =>
    Math.max(...FOOTINGS.map((footing) => slotsOn(footing, emitter))),
  );
  // 场景自己还会摆几处漏汽，留四分之一
  expect(slots.reduce((sum, count) => sum + count, 0)).toBeLessThan(quality.particleCapacity * 0.75);
});
