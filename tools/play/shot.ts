/**
 * 玩的时候的样子，在处理器上画小图，不占显卡。载入要一分钟，所以一次多画几张：
 *   node tools/play/shot.ts --spots 5,14,180/3.5,8,200 --press attack
 *   node tools/play/shot.ts --rounds 6
 * --spots 每处一张：把人放到 x,z，往 yaw 看（度，0 朝 +Z），过 8 秒画；--press 画之前按一下
 * attack、hook、roll。--rounds 让自动试玩从头走，每 8 秒一张。都不写就画标题。输出到 output/play_*.png。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { GameCamera } from '../../src/app/gameCamera.ts';
import { FIXED_STEP } from '../../src/engine/core/clock.ts';
import type { Plugin } from '../../src/engine/index.ts';
import { Pilot, PlayPlugin, type Press } from '../../src/play/index.ts';
import { ROOT } from '../lib/paths.ts';
import { createSoftwareEngine } from '../software/engine.ts';

const { values } = parseArgs({
  options: {
    level: { type: 'string', default: 'play/scald_eaves' },
    spots: { type: 'string' },
    rounds: { type: 'string', default: '0' },
    press: { type: 'string' },
    pitch: { type: 'string', default: '-8' },
    size: { type: 'string', default: '640x360' },
    out: { type: 'string', default: path.join(ROOT, 'output') },
  },
});

/** 引擎的 settleAt 每次先不画地走这么多秒，借它推进时间。 */
const ROUND = 8;
/** 截图前这么多步按键，动作正做到一半。 */
const PRESS_BEFORE = 14;

const [width, height] = values.size.split('x').map(Number);
const plugin = new PlayPlugin(values.level);
const camera = new GameCamera(plugin);
let stepsLeft = 0;
let pilot: Pilot | undefined;
/** 排在玩法前面，每一步替人按键。 */
const hand: Plugin = {
  name: 'play.hand',
  setup: ({ systems }) => systems.add({ name: 'play.hand', phase: 'fixed', update: play }),
};
const plugins = [hand, plugin, camera.plugin];
const { engine, readImage } = await createSoftwareEngine({ tier: 'low', seed: 1, width, height, plugins });
const { session } = plugin;
await engine.loadScene(session.level.scene);
session.begin(engine.world, engine.weather, engine.levels, engine.clock.time);
engine.selectShot(session.level.title.shot);
camera.elapsed = FIXED_STEP;
await mkdir(values.out, { recursive: true });

const spots = values.spots?.split('/').map((spot) => spot.split(',').map(Number)) ?? [];
const count = Math.max(spots.length, Number(values.rounds));
if (count === 0) {
  await engine.settleAt(session.level.title.weather);
  await save('title');
} else {
  session.start(engine.weather, engine.clock.time);
  camera.start(engine);
  if (spots.length === 0) pilot = new Pilot(session);
}
for (let i = 0; i < count; i++) {
  if (spots[i]) stand(spots[i]);
  stepsLeft = ROUND / FIXED_STEP;
  await engine.settleAt(engine.weather.phase(engine.clock.time + ROUND));
  await save(String(i + 1));
}
const errors = [...engine.gpu.errors, ...(await engine.shaders.collectErrors())];
if (errors.length > 0) console.log(errors.join('\n'));
// 软件设备不会自己退出
process.exit(errors.length > 0 ? 1 : 0);

function stand([x, z, yaw = 0]: number[]): void {
  session.body.place([x, 0.6, z]);
  const { intent } = session.controls;
  intent.yaw = (yaw * Math.PI) / 180;
  intent.pitch = (Number(values.pitch) * Math.PI) / 180;
}

function play(): void {
  pilot?.update(FIXED_STEP);
  if (values.press && --stepsLeft === PRESS_BEFORE) session.controls.press(values.press as Press);
}

async function save(name: string): Promise<void> {
  const file = path.join(values.out, `play_${name}.png`);
  await writeFile(file, await readImage());
  const { hunter, sky } = session.state;
  const [person, eye] = [hunter.position, engine.camera.position].map((at) => at.map((v) => v.toFixed(1)));
  console.log(
    `${file} 人 ${person} 镜头 ${eye} 血 ${hunter.health.toFixed(0)} ${hunter.action.name} ${sky.stage}`,
  );
}
