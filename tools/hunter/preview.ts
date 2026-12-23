/**
 * 不用显卡看猎手的动作：方块人画成连环图，存到 output/hunter/。
 *
 *   node tools/hunter/preview.ts --show swing_1
 *   node tools/hunter/preview.ts --show walk --view 90
 *   node tools/hunter/preview.ts --show all            # 剧本里的全部，一段一张
 *
 * --show 剧本名（scripts.ts）、动作表里的动作名，或逗号隔开的几个
 * --formal 画正式模型，不写画方块人
 * --view 相机方位角，度，0 在正前方，180 是玩的时候看的背后；--distance --height 远近高低
 * --frames 格数；--from --seconds 从第几秒看、看多久
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import type { ModelAsset } from '#engine';
import { type Pose, rotate, vec3 } from '../../src/plugins/creatures/kit.ts';
import { hunterBlockout, loadHunter } from '../../src/plugins/hunter/definition.ts';
import { type Color, Rasterizer } from '../creatures/rasterizer.ts';
import { readContent } from '../creatures/stage.ts';
import { Outfit } from './outfit.ts';
import { scriptFor, SCRIPTS } from './scripts.ts';
import { Track } from './track.ts';

const { values } = parseArgs({
  options: {
    hunter: { type: 'string', default: 'barto' },
    show: { type: 'string', default: 'all' },
    view: { type: 'string', default: '40' },
    distance: { type: 'string', default: '4.6' },
    height: { type: 'string', default: '0.25' },
    frames: { type: 'string', default: '12' },
    columns: { type: 'string', default: '6' },
    from: { type: 'string' },
    seconds: { type: 'string' },
    size: { type: 'string', default: '250x300' },
    formal: { type: 'boolean', default: false },
  },
});

const COLORS: Readonly<Record<string, Color>> = {
  iron: [74, 78, 88],
  horn: [86, 88, 74],
  pale: [214, 200, 168],
  brass: [190, 145, 60],
  rust: [60, 58, 64],
  wood: [120, 78, 50],
  flesh: [205, 150, 120],
  'materials/brass_worn': [190, 145, 60],
  'materials/human_skin': [205, 150, 120],
  'materials/leather_dark': [60, 46, 40],
  'materials/leather_brown': [120, 78, 50],
  'materials/shirt_linen': [214, 200, 168],
  'materials/work_cloth': [86, 88, 74],
  'materials/steel_hook': [140, 144, 150],
};
const FLOOR: Color = [190, 190, 196];
const OUTPUT = join(import.meta.dirname, '../../output/hunter');
const [width, height] = values.size.split('x').map(Number);
const [frames, columns] = [Number(values.frames), Number(values.columns)];

const content = readContent();
const path = `hunters/${values.hunter}/body`;
const model = hunterBlockout(content, path);
const definition = loadHunter(content, path, model);
const assets = join(import.meta.dirname, '../../public/assets');
const outfit = values.formal ? await Outfit.load(content, values.hunter, definition.rig, assets) : undefined;

function draw(track: Track): Uint8Array {
  const { pose } = track.body;
  const [x, y, z] = pose.originPosition;
  const angle = (Number(values.view) * Math.PI) / 180;
  const distance = Number(values.distance);
  const eye = [
    x + Math.sin(angle) * distance,
    y + 1 + distance * Number(values.height),
    z + Math.cos(angle) * distance,
  ];
  const canvas = new Rasterizer(width, height, eye, [x, y + 0.95, z], 0.56);
  for (let i = -4; i <= 4; i++) {
    const [cx, cz] = [Math.round(x), Math.round(z)];
    canvas.line([cx + i, y, cz - 4], [cx + i, y, cz + 4], FLOOR);
    canvas.line([cx - 4, y, cz + i], [cx + 4, y, cz + i], FLOOR);
  }
  if (outfit) outfit.draw(pose, (corners, material) => paint(canvas, corners, material.split('#')[0]));
  else drawModel(canvas, model, pose);
  return canvas.pixels;
}

function drawModel(canvas: Rasterizer, { nodes }: ModelAsset, pose: Pose): void {
  nodes.forEach(({ primitives }, bone) => {
    for (const { positions, indices, material } of primitives) {
      const corners = Array.from(indices, (index) => {
        const local = vec3.scale([...positions.subarray(index * 3, index * 3 + 3)], pose.worldScale[bone]);
        return vec3.add(rotate(local, pose.worldRotation[bone]), pose.worldPosition[bone]);
      });
      paint(canvas, corners, material);
    }
  });
}

function paint(canvas: Rasterizer, corners: readonly (readonly number[])[], material: string): void {
  const color = COLORS[material] ?? COLORS.iron;
  for (let i = 0; i < corners.length; i += 3) {
    canvas.triangle(corners[i], corners[i + 1], corners[i + 2], color);
  }
}

mkdirSync(OUTPUT, { recursive: true });
const names = values.show === 'all' ? Object.keys(SCRIPTS) : values.show.split(',');
for (const name of names) {
  const script = scriptFor(name, definition.actions);
  const from = Number(values.from ?? script.from);
  const seconds = Number(values.seconds ?? script.seconds);
  const track = new Track(definition, script.cues);
  track.run(from);
  const cells = [draw(track)];
  for (let i = 1; i < frames; i++) {
    track.run(seconds / (frames - 1));
    cells.push(draw(track));
  }
  const file = join(OUTPUT, `${name}.png`);
  await sharp({
    create: {
      width: width * columns,
      height: height * Math.ceil(frames / columns),
      channels: 3,
      background: '#fff',
    },
  })
    .composite(
      cells.map((pixels, i) => ({
        input: Buffer.from(pixels),
        raw: { width, height, channels: 3 },
        left: (i % columns) * width,
        top: Math.floor(i / columns) * height,
      })),
    )
    .png()
    .toFile(file);
  console.log(
    `output/hunter/${name}.png  从 ${from.toFixed(2)} 秒起，每格 ${(seconds / (frames - 1)).toFixed(3)} 秒`,
  );
}
