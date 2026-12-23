/** 全部检查，互不依赖的并行跑，最后汇总。运行：pnpm check */
import { spawn } from 'node:child_process';
import { stampFiles } from './lib/checkInputs.ts';
import { ROOT } from './lib/paths.ts';

const CHECKS: Readonly<Record<string, string>> = {
  类型: 'tsc --noEmit',
  规范: 'eslint . --cache --cache-location node_modules/.cache/eslint/',
  格式: 'prettier --check . --cache --log-level warn',
  单元测试: 'vitest run',
  显卡: 'node tools/checkGpu.ts',
};

interface Result {
  readonly name: string;
  readonly ok: boolean;
  readonly seconds: number;
  readonly output: string;
}

const stamp = stampFiles();
const results = await Promise.all(Object.entries(CHECKS).map(([name, command]) => run(name, command)));
for (const { name, ok, seconds, output } of results) {
  console.log(`${ok ? '通过' : '失败'}  ${name}（${seconds.toFixed(1)} 秒）`);
  if (!ok || name === '显卡') console.log(output.trim().replace(/^/gm, '      '));
}
const isStale = stampFiles() !== stamp;
if (isStale) console.log('失败  检查期间有文件改过，各项查的不是同一份，请重跑（没变的显卡检查会直接认）');
process.exitCode = !isStale && results.every(({ ok }) => ok) ? 0 : 1;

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
