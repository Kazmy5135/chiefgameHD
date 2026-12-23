import { globSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ContentLibrary } from '../../../src/engine/index.ts';
import { EffectLibrary } from '../../../src/plugins/vfx/effects/effectLibrary.ts';
import type { AppearanceKind } from '../../../src/plugins/vfx/effects/schema.ts';
import { peakPopulation } from '../../../src/plugins/vfx/emitters/emissionClock.ts';
import { atmosphereSchema } from '../../../src/plugins/vfx/fog/atmosphere.ts';
import { loadFlipbooks } from '../../../src/plugins/vfx/textures/flipbook.ts';

const files = globSync('content/effects/**/*.json').map((file): [string, unknown] => [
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
