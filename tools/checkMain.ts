/**
 * 盯着 main：有新提交就把最新那个检出来做一次完整检查，攒着的几个提交合成一次。只由一个会话开着。
 *   git worktree add --detach ../.main-check origin/main     第一次先单独建一个工作树，里面装好依赖
 *   node tools/checkMain.ts --in ../.main-check
 * 加 --once 就查到最新为止，不再等后面的提交。
 * 过了就把本机的 refs/checked/main 挪到那个提交，各工作树都看得见；没过就列出可疑的提交，退出。
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { git, tryGit } from './lib/git.ts';

const POLL_MS = 30_000;
const CHECKED = 'refs/checked/main';

const { values } = parseArgs({ options: { in: { type: 'string' }, once: { type: 'boolean' } } });
if (values.in === undefined) throw new Error('用 --in 给出专门检查 main 的工作树');
const tree = path.resolve(values.in);

for (;;) {
  const newest = fetchMain();
  if (newest === lastChecked()) {
    if (values.once) break;
    await sleep(POLL_MS);
    continue;
  }
  console.log(`${new Date().toLocaleTimeString('zh-CN')} 检查 ${describe(newest)}`);
  git(['checkout', '--quiet', '--detach', newest], tree);
  if (!runInTree('pnpm install --frozen-lockfile --prefer-offline --silent') || !runInTree('pnpm check')) {
    console.error(`main 没过。上次通过以后进来的：\n${listSuspects(newest)}`);
    process.exit(1);
  }
  git(['update-ref', CHECKED, newest]);
}

/** 网络不通时用上次取到的，下一轮再试。 */
function fetchMain(): string {
  const { ok, output } = tryGit(['fetch', '--quiet', 'origin']);
  if (!ok) console.error(output);
  return git(['rev-parse', 'origin/main']);
}

function lastChecked(): string | undefined {
  const { ok, output } = tryGit(['rev-parse', '--verify', '--quiet', CHECKED]);
  return ok ? output : undefined;
}

function runInTree(command: string): boolean {
  return spawnSync(command, { cwd: tree, shell: true, stdio: 'inherit' }).status === 0;
}

function describe(commit: string): string {
  return git(['log', '-1', '--format=%h %s', commit]);
}

function listSuspects(newest: string): string {
  const checked = lastChecked();
  const range = checked === undefined ? ['-10', newest] : [`${checked}..${newest}`];
  return git(['log', '--no-merges', '--format=%h %s', ...range]);
}
