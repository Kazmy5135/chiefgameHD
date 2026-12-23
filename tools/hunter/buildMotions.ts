/**
 * 姿态稿 → 动作数据。稿子里手写成「手在哪、柄朝哪」，这里反求成手臂通道，别的通道原样抄过去。
 *
 *   node tools/hunter/buildMotions.ts barto            # 全部
 *   node tools/hunter/buildMotions.ts barto swing_1    # 只看这几个反求得准不准
 *
 * 稿子在 tools/hunter/poses/<名字>.json，结果写进 content/hunters/<名字>/motions.json；要改动作改稿子。
 * 稿子的键里比 motionSchema 多两样：hands.r / hands.l（见 fitArm.ts），和 base：没写的躯干通道照哪个姿势补，只用来反求。
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { motionsSchema, Rig, rigSchema, Skeleton } from '../../src/plugins/creatures/kit.ts';
import { hunterBlockout } from '../../src/plugins/hunter/definition.ts';
import { hunterSchema } from '../../src/plugins/hunter/hunterSchema.ts';
import { readContent } from '../creatures/stage.ts';
import { armChannels, fitArm, type HandTarget } from './fitArm.ts';

interface PoseKey {
  readonly at: number;
  readonly ease?: string;
  readonly pose?: Readonly<Record<string, number>>;
  readonly hands?: { readonly l?: HandTarget; readonly r?: HandTarget };
}
interface PoseMotion {
  readonly base?: string;
  readonly keys: readonly PoseKey[];
}

const ROOT = join(import.meta.dirname, '../..');
const [name, ...only] = process.argv.slice(2);
if (!name) throw new Error('要写哪个猎手，如 barto');
const content = readContent();
const { rig: rigPath } = content.load(`hunters/${name}/body`, hunterSchema);
const rig = new Rig(
  content.load(rigPath, rigSchema),
  new Skeleton(hunterBlockout(content, `hunters/${name}/body`)),
);
const source = JSON.parse(readFileSync(join(ROOT, `tools/hunter/poses/${name}.json`), 'utf8')) as Record<
  string,
  PoseMotion
>;

/** 反求一遍要一分钟；骨架、稿子没变的键用上次的。 */
const CACHE = join(ROOT, `node_modules/.cache/hunter/${name}.json`);
type Fit = ReturnType<typeof fitArm>;
const cache: Record<string, Fit> = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};
const setup = JSON.stringify([
  content.peek(rigPath),
  content.peek(content.load(`hunters/${name}/body`, hunterSchema).blockout),
  fitArm.toString(),
]);

function fit(...args: Parameters<typeof fitArm> extends [Rig, ...infer Rest] ? Rest : never): Fit {
  const key = createHash('sha1')
    .update(setup + JSON.stringify(args))
    .digest('hex');
  return (cache[key] ??= fitArm(rig, ...args));
}

/** 反求允许差多少：米、度。 */
const LOOSE = { miss: 0.04, turned: 25 };

function build(motion: string, { base, keys, ...rest }: PoseMotion): object {
  const posture: Record<string, number> = Object.assign(
    {},
    ...(base ? source[base].keys.map(({ pose }) => pose) : []),
  );
  const known: Partial<Record<'l' | 'r', number[]>> = {};
  const built = keys.map(({ hands = {}, pose = {}, ...key }) => {
    // 这一刻没写的躯干通道，照前面写过的算。
    Object.assign(posture, pose);
    const fitted = (['l', 'r'] as const).flatMap((side) => {
      const target = hands[side];
      if (!target) return [];
      const { values, miss, turned } = fit(posture, side, target, known[side]);
      known[side] = values;
      if (miss > LOOSE.miss || turned > LOOSE.turned || only.length > 0) {
        console.log(
          `${motion} ${key.at}s ${side} 差 ${(miss * 100).toFixed(1)} 厘米 ${turned.toFixed(0)}° [${values.join(' ')}]`,
        );
      }
      return armChannels(side).map((channel, i) => [channel, values[i]] as const);
    });
    return { ...key, pose: { ...Object.fromEntries(fitted), ...pose } };
  });
  return { ...rest, keys: built };
}

const wanted = Object.entries(source).filter(([motion]) => only.length === 0 || only.includes(motion));
const motions = Object.fromEntries(
  wanted.map(([motion, authored]) => [motion, 'mirrorOf' in authored ? authored : build(motion, authored)]),
);
motionsSchema.parse(motions);
mkdirSync(dirname(CACHE), { recursive: true });
writeFileSync(CACHE, JSON.stringify(cache));
if (only.length === 0) {
  const file = join(ROOT, `content/hunters/${name}/motions.json`);
  const options = await resolveConfig(file);
  writeFileSync(file, await format(JSON.stringify(motions), { ...options, parser: 'json' }));
}
