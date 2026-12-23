/**
 * 合进 main 前的检查，互不依赖的并行跑，跑完一项打印一项。
 *   pnpm check                     完整检查，含真显卡
 *   pnpm check --merged <提交>     这个提交做过完整检查、之后只合了 main：不重跑显卡，改看软件小图；
 *                                  不符合条件会说明原因，照样跑完整的
 * 提交好的内容在本机 24 小时内查过，就不再重跑类型、规范、格式和单元测试；显卡检查自己也会认，见 checkGpu.ts。
 */
import { spawn } from 'node:child_process';
import os from 'node:os';
import { parseArgs } from 'node:util';
import { whyFullCheck } from './check/mergeRules.ts';
import { stampFiles } from './lib/checkInputs.ts';
import { git } from './lib/git.ts';
import { MachineLock } from './lib/machineLock.ts';
import { PassedChecks } from './lib/passedChecks.ts';
import { ROOT } from './lib/paths.ts';

/** 一套单元测试要占满四个核好几分钟，几个会话一起跑谁都快不了，还会超时。 */
const UNIT_TESTS = '单元测试';
const UNIT_TEST_TURN = new MachineLock({
  id: 'chiefgame-tests',
  label: UNIT_TESTS,
  stuckAfterMs: 20 * 60 * 1000,
  slots: 2,
});

const CODE_CHECKS = {
  类型: 'tsc --noEmit',
  规范: 'eslint . --cache --cache-location node_modules/.cache/eslint/',
  格式: 'prettier --check . --cache --log-level warn',
  [UNIT_TESTS]: 'vitest run',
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
  readonly ok: boolean;
  readonly seconds: number;
  readonly output: string;
}

// 会话里起的进程优先级都偏低，检查要排在它们前面；子进程跟着这一级
os.setPriority(os.constants.priority.PRIORITY_NORMAL);

const { values } = parseArgs({ options: { merged: { type: 'string' } } });
const passed = new PassedChecks();
const tree = committedTree();
const known = tree && passed.find('code', { hash: () => tree });
if (known) {
  const time = new Date(known.time).toLocaleTimeString('zh-CN');
  console.log(`通过  ${Object.keys(CODE_CHECKS).join('、')}：同样的内容 ${known.where} 在 ${time} 查过`);
}

const stamp = stampFiles();
const [codeResults, renderResults] = await Promise.all([
  runAll(known ? {} : CODE_CHECKS),
  runAll(chooseRenderChecks(values.merged)),
]);
const isStale = stampFiles() !== stamp;
if (isStale) console.log('失败  检查期间有文件改过，各项查的不是同一份，请重跑（没变的显卡检查会直接认）');
if (!known && tree && tree === committedTree() && codeResults.every(({ ok }) => ok))
  passed.add('code', { inputs: { tree }, report: [], where: ROOT, time: Date.now() });
process.exitCode = !isStale && [...codeResults, ...renderResults].every(({ ok }) => ok) ? 0 : 1;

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

/** 一起跑，每项跑完就打印。 */
function runAll(checks: Readonly<Record<string, string>>): Promise<Result[]> {
  return Promise.all(
    Object.entries(checks).map(async ([name, command]) => {
      const result = await (name === UNIT_TESTS ? runInTurn(command) : run(command));
      const { ok, seconds, output } = result;
      console.log(`${ok ? '通过' : '失败'}  ${name}（${seconds.toFixed(1)} 秒）`);
      if (!ok || VERBOSE.has(name)) console.log(output.trim().replace(/^/gm, '      '));
      return result;
    }),
  );
}

async function runInTurn(command: string): Promise<Result> {
  const { result } = await UNIT_TEST_TURN.use(Date.now(), () => run(command));
  return result;
}

function run(command: string): Promise<Result> {
  const started = performance.now();
  return new Promise((resolve) => {
    // 由 pnpm 启动时 node_modules/.bin 已在 PATH 里
    const env = { ...process.env, CHIEFGAME_CHECK: '1' };
    const child = spawn(command, { cwd: ROOT, shell: true, env });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.on('close', (code) => {
      resolve({ ok: code === 0, seconds: (performance.now() - started) / 1000, output });
    });
  });
}
