/**
 * 合进 main 前的检查，互不依赖的并行跑，最后汇总。
 *   pnpm check                     完整检查，含真显卡
 *   pnpm check --merged <提交>     这个提交做过完整检查、之后只合了 main：不重跑显卡，改看软件小图；
 *                                  不符合条件会说明原因，照样跑完整的
 * 提交好的内容和本机 24 小时内完整查过的一模一样时，直接认。
 */
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { whyFullCheck } from './check/mergeRules.ts';
import { stampFiles } from './lib/checkInputs.ts';
import { git } from './lib/git.ts';
import { PassedChecks } from './lib/passedChecks.ts';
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
const passed = new PassedChecks();
const tree = committedTree();
const same = tree && passed.find('whole', { hash: () => tree });
if (same) {
  console.log(
    `通过  内容和 ${same.where} 在 ${new Date(same.time).toLocaleTimeString('zh-CN')} 完整查过的一样`,
  );
  process.exit();
}

const renderChecks = chooseRenderChecks(values.merged);
const checks: Record<string, string> = { ...CODE_CHECKS, ...renderChecks };
const stamp = stampFiles();
const results = await Promise.all(Object.entries(checks).map(([name, command]) => run(name, command)));
for (const { name, ok, seconds, output } of results) {
  console.log(`${ok ? '通过' : '失败'}  ${name}（${seconds.toFixed(1)} 秒）`);
  if (!ok || VERBOSE.has(name)) console.log(output.trim().replace(/^/gm, '      '));
}
const isStale = stampFiles() !== stamp;
if (isStale) console.log('失败  检查期间有文件改过，各项查的不是同一份，请重跑（没变的显卡检查会直接认）');
const isPassed = !isStale && results.every(({ ok }) => ok);
if (isPassed && renderChecks === GPU_CHECK && tree && tree === committedTree())
  passed.add('whole', { inputs: { tree }, report: [], where: ROOT, time: Date.now() });
process.exitCode = isPassed ? 0 : 1;

/** 当前内容的摘要；有没提交的改动时没有。 */
function committedTree(): string | undefined {
  return git(['status', '--porcelain']) ? undefined : git(['rev-parse', 'HEAD^{tree}']);
}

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
