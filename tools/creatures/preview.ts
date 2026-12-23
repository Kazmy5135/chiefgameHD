/**
 * 离线看怪物动作：不用显卡和浏览器，把方块骨架画成连环图和动图。
 *
 *   node tools/creatures/preview.ts --creature kettle_crab --show crab_slam
 *   node tools/creatures/preview.ts --creature kettle_crab --hunter 0,0,4 --seconds 12 --weather 50
 *
 * --show     状态名或动作名，循环演示；不写就跑真正的行为
 * --walk     演示时一边往前走，米/秒
 * --view     相机方位角，度，0 在怪物正前方；默认 35
 * --hunter   占位猎手的位置，不写时演示放在 4 米外、行为没有猎手
 * --meter    水位、炉温、压力这类量定在多少，可写几个：--meter pressure=90
 * --seconds  时长；--frames 连环图的格数；--from 从第几秒开始画
 * 结果在 output/creatures/。
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { FIXED_STEP } from '#engine';
import { drawStage, type Shot } from './drawStage.ts';
import { Stage } from './stage.ts';

const { values } = parseArgs({
  options: {
    creature: { type: 'string', default: 'kettle_crab' },
    show: { type: 'string' },
    walk: { type: 'string' },
    view: { type: 'string', default: '35' },
    distance: { type: 'string', default: '8.5' },
    hunter: { type: 'string' },
    seconds: { type: 'string' },
    from: { type: 'string', default: '0' },
    frames: { type: 'string', default: '15' },
    weather: { type: 'string', default: '16' },
    seed: { type: 'string', default: '1' },
    name: { type: 'string' },
    meter: { type: 'string', multiple: true, default: [] },
  },
});

const OUTPUT = join(import.meta.dirname, '../../output/creatures');
const CELL = { width: 420, height: 300 };
const COLUMNS = 5;
const ANIMATION_FPS = 20;

const hunter = (values.hunter ?? (values.show ? '0,0,4' : undefined))?.split(',').map(Number);
const stage = new Stage({
  seed: Number(values.seed),
  weather: Number(values.weather),
  hunter: hunter as [number, number, number] | undefined,
  still: values.show !== undefined,
});
const walk = values.walk === undefined ? undefined : Number(values.walk);
const showcase = values.show === undefined ? undefined : { show: values.show, rest: 1, walk };
const meters = Object.fromEntries(
  values.meter.map((entry): [string, number] => {
    const [meter, amount] = entry.split('=');
    return [meter, Number(amount)];
  }),
);
const creature = stage.spawn(values.creature, { showcase, meters });
const shown =
  values.show === undefined ? undefined : stage.definition(values.creature).motions.get(values.show);
const seconds = Number(values.seconds ?? (shown ? shown.config.duration + 0.5 : 4));

/** 相机跟着怪物平移，不跟着转，这样看得出它在往哪走。 */
function shot(): Shot {
  const angle = (Number(values.view) * Math.PI) / 180;
  const distance = Number(values.distance);
  const [x, , z] = creature.mover.position;
  const height = distance * 0.09;
  return {
    ...CELL,
    target: [x, height, z],
    eye: [x + Math.sin(angle) * distance, height + distance * 0.35, z + Math.cos(angle) * distance],
  };
}

const frames: Uint8Array[] = [];
const sheet: Uint8Array[] = [];
const from = Number(values.from);
// 演示时第一秒在歇着，从快要起手时开始画。
stage.run(from > 0 || !showcase ? from : 0.85);
const steps = Math.round(seconds / FIXED_STEP);
const sheetFrames = Number(values.frames);
const everyFrame = Math.round(1 / FIXED_STEP / ANIMATION_FPS);
for (let i = 0; i <= steps; i++) {
  stage.step();
  const due = sheet.length < sheetFrames && i >= (sheet.length * steps) / (sheetFrames - 1);
  if (i % everyFrame !== 0 && !due) continue;
  const { pixels } = drawStage(stage, shot());
  if (i % everyFrame === 0) frames.push(pixels);
  if (due) sheet.push(pixels);
}

mkdirSync(OUTPUT, { recursive: true });
const name = values.name ?? `${values.creature}-${values.show ?? 'behavior'}`;
const raw = { ...CELL, channels: 3 as const };
const rows = Math.ceil(sheet.length / COLUMNS);
await Promise.all([
  sharp({
    create: { width: CELL.width * COLUMNS, height: CELL.height * rows, channels: 3, background: '#fff' },
  })
    .composite(
      sheet.map((pixels, i) => ({
        input: Buffer.from(pixels),
        raw,
        left: (i % COLUMNS) * CELL.width,
        top: Math.floor(i / COLUMNS) * CELL.height,
      })),
    )
    .png()
    .toFile(join(OUTPUT, `${name}.png`)),
  sharp(Buffer.concat(frames), {
    raw: { width: CELL.width, height: CELL.height * frames.length, channels: 3, pageHeight: CELL.height },
  })
    .webp({ quality: 70, delay: frames.map(() => 1000 / ANIMATION_FPS), loop: 0 })
    .toFile(join(OUTPUT, `${name}.webp`)),
]);
console.log(join('output/creatures', name));
