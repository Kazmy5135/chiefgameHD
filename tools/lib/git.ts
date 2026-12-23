import { spawnSync } from 'node:child_process';
import { ROOT } from './paths.ts';

export interface GitResult {
  readonly ok: boolean;
  readonly output: string;
}

/** 失败也返回，由调用的人判断：有些命令用退出码回答是或否。 */
export function tryGit(args: readonly string[], cwd = ROOT): GitResult {
  const { status, stdout, stderr } = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return { ok: status === 0, output: (status === 0 ? stdout : stdout + stderr).trim() };
}

export function git(args: readonly string[], cwd = ROOT): string {
  const { ok, output } = tryGit(args, cwd);
  if (!ok) throw new Error(`git ${args.join(' ')} 失败\n${output}`);
  return output;
}

export function lines(output: string): string[] {
  return output.split('\n').filter(Boolean);
}
