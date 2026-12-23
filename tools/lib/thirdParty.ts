import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

interface PackageJson {
  readonly name: string;
  readonly version: string;
  readonly license?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
}

/** 成品里可能带着的全部第三方包和它们的许可证原文；`dependencies` 里的、再往下依赖的都算。 */
export function thirdPartyNotices(root: string): string {
  const found = new Map<string, string>();
  collect(root, found);
  const notices = [...found].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, notice]) => notice);
  return ['本游戏用到下列第三方软件，许可证原文附后。', ...notices].join(`\n\n${'='.repeat(72)}\n\n`);
}

function collect(directory: string, found: Map<string, string>): void {
  for (const name of Object.keys(readPackage(directory).dependencies ?? {})) {
    const dependency = locate(name, directory);
    const { version, license = '未注明' } = readPackage(dependency);
    const key = `${name} ${version}`;
    if (found.has(key)) continue;
    found.set(key, `${key}（${license}）\n\n${readLicense(dependency, key)}`);
    collect(dependency, found);
  }
}

/** 和 Node 一样往上一层层找 node_modules；pnpm 装的要先解开链接，才找得到它自己的依赖。 */
function locate(name: string, from: string): string {
  for (let directory = from; ; directory = path.dirname(directory)) {
    try {
      return realpathSync(path.join(directory, 'node_modules', name));
    } catch {
      if (directory === path.dirname(directory)) throw new Error(`没有安装 ${name}，先跑 pnpm install`);
    }
  }
}

function readPackage(directory: string): PackageJson {
  return JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8')) as PackageJson;
}

function readLicense(directory: string, key: string): string {
  const file = readdirSync(directory).find((entry) => /^licen[sc]e(\.\w+)?$/i.test(entry));
  if (!file) throw new Error(`${key} 没有带许可证原文，要在成品里另外写上`);
  return readFileSync(path.join(directory, file), 'utf8').trim();
}
