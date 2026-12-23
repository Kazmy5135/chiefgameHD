/**
 * 看场景里埋伏的怪出场顺不顺：人走近，它从藏的地方出来、走到位、动手，一路查陷进台面、穿柱子墙板、脚打滑。
 * 不用显卡，一只二三十秒；几只要看就一起开，别超过四个。
 *
 *   node tools/creatures/entrance.ts crab_plaza
 *   node tools/creatures/entrance.ts stoker_dome --seconds 60 --near 3
 *   node tools/creatures/entrance.ts crab_plaza --path "[[34,0,28],[30,0,20]]"     # 排路线时试一条
 *
 * 名字是场景里实体的名字，写错会列出全部。--near 人停在它要去的地方前面几米。
 */
import { parseArgs } from 'node:util';
import { FIXED_STEP } from '../../src/engine/core/clock.ts';
import type { Vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { SceneBench } from './sceneBench.ts';
import { over, StepCheck, type Worst } from './stepCheck.ts';

/** 出场头一下悬着的脚还没到位，从这一秒看起。 */
const SETTLED = 1;
const LISTED = 6;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    scene: { type: 'string', default: 'scald_eaves' },
    seconds: { type: 'string', default: '40' },
    near: { type: 'string', default: '5' },
    path: { type: 'string' },
  },
});

const path = values.path === undefined ? undefined : (JSON.parse(values.path) as Vec3[]);
const bench = new SceneBench(values.scene, positionals[0] ?? '', path);
const check = new StepCheck(bench.perception.ground, bench.perception.solids);
const states: string[] = [];
let last: string | undefined;
for (let i = 0; i < Number(values.seconds) / FIXED_STEP; i++) {
  bench.step(Number(values.near));
  const { creature, time } = bench;
  if (!creature) continue;
  if (creature.stateName !== last) states.push(`${time.toFixed(1)} ${creature.stateName}`);
  last = creature.stateName;
  if (time > SETTLED) check.observe(creature, time);
}

console.log(`== ${positionals[0]}`);
console.log(`  ${states.join(' → ')}`);
console.log(`  陷进台面：${report(over(check.sunk, 0.08))}`);
console.log(`  穿柱子墙板：${report(over(check.blocked, 0.05))}`);
console.log(`  踩住的脚一步滑：${report(over(check.slipped, 0.002))}`);

function report(worst: readonly Worst[]): string {
  const shown = worst
    .slice(0, LISTED)
    .map(({ bone, amount, time }) => `${bone} ${(amount * 100).toFixed(1)}cm@${time.toFixed(1)}`);
  return shown.length > 0 ? shown.join('、') : '无';
}
