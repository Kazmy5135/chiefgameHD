/**
 * 不用显卡，让自动试玩从推门打到结账，边玩边报；没交成货就以 1 退出：
 *   node tools/play/run.ts
 *   node tools/play/run.ts --seconds 120 --from -20,-54 --only sovereign   只打旧王
 */
import { parseArgs } from 'node:util';
import type { GameEvent } from '../../src/game/index.ts';
import { Pilot } from '../../src/play/index.ts';
import { PlayBench } from './bench.ts';

const { values } = parseArgs({
  options: {
    seconds: { type: 'string', default: '1200' },
    from: { type: 'string' },
    only: { type: 'string' },
    seed: { type: 'string', default: '1' },
  },
});

/** 每隔这么多步报一次人在哪、血还剩多少。 */
const REPORT_STEPS = 10 * 60;
const TOLD: ReadonlySet<GameEvent['type']> = new Set([
  'stage',
  'boss',
  'cable',
  'gained',
  'lifted',
  'dropped',
  'spoiled',
  'down',
  'respawned',
  'line',
  'settled',
]);

const creatures = (name: string): boolean => values.only === undefined || name === values.only;
const play = new PlayBench({ creatures, seed: Number(values.seed) });
play.start();
if (values.from) {
  const [x, z] = values.from.split(',').map(Number);
  play.teleport(x, z);
}
play.session.pilot = new Pilot(play.session);
let steps = 0;
let told = 0;
const isSettled = play.run(
  Number(values.seconds),
  () => play.state.mode === 'settled',
  () => {
    for (; told < play.log.length; told++) tell(play.log[told]);
    if (steps++ % REPORT_STEPS === 0) report();
  },
);
report();
const { settlement } = play.state;
console.log(
  settlement
    ? `${settlement.outcome}，${settlement.total} 块，倒 ${settlement.deaths} 次`
    : `${values.seconds} 秒还没结账`,
);
process.exitCode = isSettled && settlement?.outcome === 'delivered' ? 0 : 1;

function tell(event: GameEvent): void {
  if (!TOLD.has(event.type)) return;
  const { type, ...rest } = event;
  console.log(`  ${play.time.toFixed(1)} ${type} ${JSON.stringify(rest)}`.slice(0, 160));
}

function report(): void {
  const { hunter, stage, objective, sky, boss } = play.state;
  const at = hunter.position.map((value) => value.toFixed(1)).join(', ');
  const king = boss ? `，旧王 ${boss.stage} ${boss.health.toFixed(0)}` : '';
  console.log(
    `${play.time.toFixed(0)} 秒 ${stage}/${objective} (${at}) 血 ${hunter.health.toFixed(0)} ${sky.stage}${king}`,
  );
}
