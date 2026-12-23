/**
 * 合进 main 前的检查，互不依赖的并行跑，最后汇总。
 *   pnpm check                     完整检查，含真显卡
 *   pnpm check --merged <提交>     这个提交做过完整检查、之后只合了 main：不重跑显卡，改看软件小图；
 *                                  不符合条件会说明原因，照样跑完整的
 */
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { whyFullCheck } from './check/mergeRules.ts';
import { stampFiles } from './lib/checkInputs.ts';
import { ROOT } from './lib/paths.ts';

const CODE_CHECKS = {
  类型: 'tsc --noEmit',
  规范: 'eslint . --cache --cache-location node_modules/.cache/eslint/',
  格式: 'prettier --check . --cache --log-level warn',
  单元测试: 'vitest run',
};
const GPU_CHECK = { 显卡: 'node tools/checkGpu.ts' };
const SMALL_SHOT = 'node tools/shot.ts --software --size 320x180 --out output/check';
const SOFTWARE_CHECKS = {
  着色器: 'node tools/shaders.ts',
  试验台小图: `${SMALL_SHOT} --scene test_bench --shot hero`,
  沸雨檐城小图: `${SMALL_SHOT} --scene scald_eaves --shot 02_rain`,
};
/** 过了也把输出打出来的几项。 */
const VERBOSE = new Set(['显卡', ...Object.keys(SOFTWARE_CHECKS)]);

interface Result {
  readonly name: string;
  readonly ok: boolean;
  readonly seconds: number;
  readonly output: string;
}

const { values } = parseArgs({ options: { merged: { type: 'string' } } });
const checks: Record<string, string> = { ...CODE_CHECKS, ...chooseRenderChecks(values.merged) };
const stamp = stampFiles();
const results = await Promise.all(Object.entries(checks).map(([name, command]) => run(name, command)));
for (const { name, ok, seconds, output } of results) {
  console.log(`${ok ? '通过' : '失败'}  ${name}（${seconds.toFixed(1)} 秒）`);
  if (!ok || VERBOSE.has(name)) console.log(output.trim().replace(/^/gm, '      '));
}
const isStale = stampFiles() !== stamp;
if (isStale) console.log('失败  检查期间有文件改过，各项查的不是同一份，请重跑（没变的显卡检查会直接认）');
process.exitCode = !isStale && results.every(({ ok }) => ok) ? 0 : 1;

function chooseRenderChecks(checked: string | undefined): Record<string, string> {
  if (checked === undefined) return GPU_CHECK;
  const reason = whyFullCheck(checked);
  if (reason === undefined) return SOFTWARE_CHECKS;
  console.log(`要跑完整检查：${reason}`);
  return GPU_CHECK;
}

function run(name: string, command: string): Promise<Result> {
  const started = performance.now();
  return new Promise((resolve) => {
    // 由 pnpm 启动时 node_modules/.bin 已在 PATH 里
    const child = spawn(command, { cwd: ROOT, shell: true });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.on('close', (code) => {
      resolve({ name, ok: code === 0, seconds: (performance.now() - started) / 1000, output });
    });
  });
}
