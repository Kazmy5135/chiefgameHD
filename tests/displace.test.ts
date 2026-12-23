import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { preprocess } from '../src/engine/gpu/preprocess.ts';

const SOURCE = join(import.meta.dirname, '../src');
const GRASS = 'test/grass.wgsl';

function read(path: string): string {
  return path === GRASS
    ? '#include "engine/shaders/wind.wgsl"\nfn displace(input: DisplaceInput) -> vec3f { return windSway(input, input.color.b, input.color.a, 0.05, 1.6); }'
    : readFileSync(join(SOURCE, path), 'utf8');
}

const PASSES = readdirSync(join(SOURCE, 'engine/render/shaders')).filter((file) =>
  /^mesh_(depth|forward|gbuffer)/.test(file),
);

it.each(PASSES)('%s：会动的材质在这个 pass 里也挪顶点，不会动的一行都不多', (file) => {
  const compile = (extra: Record<string, boolean>): string =>
    preprocess(
      {
        path: `engine/render/shaders/${file}`,
        defines: {
          SURFACE_MODEL: GRASS,
          SURFACE_WEATHER: 'engine/shaders/hooks/surface_weather.wgsl',
          SHADOW_SAMPLES: 4,
          ...extra,
        },
      },
      read,
    ).code;
  expect(compile({ DISPLACED: true })).toContain('+ displace(input)');
  expect(compile({})).not.toContain('+ displace(input)');
});
