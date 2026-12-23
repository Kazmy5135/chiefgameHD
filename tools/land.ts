/**
 * 把当前分支推进 main：
 *   pnpm land <提交>     这个提交在自己分支上做过完整检查
 * 先排队，一次只有一个会话在合，检查完 main 不会已经又动了。轮到以后合进最新的 main、
 * 跑 `pnpm check --merged`、推上去。有冲突或检查没过就停下，main 不受影响。
 */
import { spawnSync } from 'node:child_process';
import { git, tryGit } from './lib/git.ts';
import { MachineLock } from './lib/machineLock.ts';
import { ROOT } from './lib/paths.ts';

const TURN = new MachineLock({ id: 'chiefgame-land', label: '合并', stuckAfterMs: 40 * 60 * 1000 });

const [checked] = process.argv.slice(2);
if (checked === undefined) throw new Error('要给出做过完整检查的提交：pnpm land <提交>');
if (git(['status', '--porcelain'])) throw new Error('有没提交的改动');

const { result: failure, waited, held } = await TURN.use(Date.now(), land);
const [waitedSeconds, heldSeconds] = [waited, held].map((ms) => (ms / 1000).toFixed(0));
console.log(failure ?? `已进 main：${git(['log', '-1', '--format=%h %s'])}`);
console.log(`排队 ${waitedSeconds} 秒，合并 ${heldSeconds} 秒`);
process.exitCode = failure === undefined ? 0 : 1;

/** 返回没成的原因。 */
async function land(): Promise<string | undefined> {
  git(['fetch', '--quiet', 'origin']);
  const merged = tryGit(['merge', '--no-edit', 'origin/main']);
  if (!merged.ok) {
    tryGit(['merge', '--abort']);
    return `和 main 有冲突，解好、完整检查过再来\n${merged.output}`;
  }
  const check = spawnSync(`node tools/check.ts --merged ${checked}`, {
    cwd: ROOT,
    shell: true,
    stdio: 'inherit',
  });
  if (check.status !== 0) return '检查没过';
  const pushed = tryGit(['push', 'origin', 'HEAD:main']);
  return pushed.ok ? undefined : `没推上去，有人没排队就推了，再跑一次\n${pushed.output}`;
}
