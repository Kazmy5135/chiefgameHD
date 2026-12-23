import { git, lines, tryGit } from '../lib/git.ts';

/** 谁都在用的代码，改了就可能影响别人的画面。 */
const SHARED =
  /^(src\/(?!plugins\/)|src\/plugins\/index\.ts|index\.html|vite\.config\.ts|package\.json|pnpm-lock\.yaml)/;

/**
 * 合完 main 能不能不重跑显卡检查。checked 是自己分支上做过完整检查的提交。
 * 能就返回 undefined，不能就返回原因。
 */
export function whyFullCheck(checked: string, main = 'origin/main'): string | undefined {
  if (git(['status', '--porcelain'])) return '有没提交的改动';
  if (!tryGit(['merge-base', '--is-ancestor', main, 'HEAD']).ok) return `还没合进最新的 ${main}`;
  // 让 git 重新自动合一遍，和现在的内容逐字节比：解过冲突、合完又改过，都会不一样
  const merged = tryGit(['merge-tree', '--write-tree', checked, main]);
  if (!merged.ok) return `${checked} 和 ${main} 有冲突`;
  if (merged.output !== git(['rev-parse', 'HEAD^{tree}'])) return `${checked} 之后除了合 main 还改过别的`;
  const fork = git(['merge-base', checked, main]);
  const theirs = lines(git(['diff', '--name-only', fork, main]));
  return whyRisky(lines(git(['diff', '--name-only', main, 'HEAD'])), theirs);
}

/** ours 是这个分支改的文件，theirs 是分支上次合 main 以后 main 上改的。 */
export function whyRisky(ours: readonly string[], theirs: readonly string[]): string | undefined {
  const shared = ours.find((file) => SHARED.test(file));
  if (shared) return `改了公共代码 ${shared}`;
  const plugins = new Set(ours.flatMap((file) => /^src\/plugins\/([^/]+)\//.exec(file)?.[1] ?? []));
  if (plugins.size > 1) return `改了不止一个模块：${[...plugins].join('、')}`;
  const both = ours.find((file) => file.startsWith('src/') && theirs.includes(file));
  if (both) return `main 上也改了 ${both}`;
  return undefined;
}
