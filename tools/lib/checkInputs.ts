import { createHash } from 'node:crypto';
import { globSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { UsedFiles } from '../../src/app/automation.ts';
import type { ContentLibrary } from '../../src/engine/content/contentLibrary.ts';
import { ROOT } from './paths.ts';

/** 一次检查读过的东西：输入名对内容的摘要。 */
export type Inputs = Readonly<Record<string, string>>;

/** 不管哪个场景都会影响结果的：全部 TS、页面、依赖版本，和检查脚本自己。 */
const CODE = [
  'src/**/*.{ts,css}',
  'index.html',
  'vite.config.ts',
  'pnpm-lock.yaml',
  'tools/checkGpu.ts',
  'tools/check/*.ts',
  'tools/lib/page.ts',
];
const EVERYTHING = [...CODE, 'src/**/*.wgsl', 'content/**/*.json', 'public/assets/**/*.*'];

/**
 * 算输入的摘要。输入名是「种类:名字」，如 `shader:engine/shaders/sky.wgsl`；
 * `code:` 是全部代码，`shaders:` 是全部着色器。
 */
export class InputHasher {
  private readonly content: ContentLibrary;
  private readonly known = new Map<string, string>();

  /** content 要换好模型套装，和页面里用的一样。 */
  constructor(content: ContentLibrary) {
    this.content = content;
  }

  /** 名字对应的东西已经没有时返回空串。 */
  hash(input: string): string {
    let hash = this.known.get(input);
    if (hash === undefined) this.known.set(input, (hash = this.compute(input)));
    return hash;
  }

  hashAll(
    { content, listings, shaders }: UsedFiles,
    assets: Iterable<string>,
    others: readonly string[],
  ): Inputs {
    const names = [
      'code:',
      ...others,
      ...content.map((file) => `content:${file}`),
      ...listings.map((directory) => `listing:${directory}`),
      ...shaders.map((file) => `shader:${file}`),
      ...[...assets].map((file) => `asset:${file}`),
    ];
    return Object.fromEntries(names.map((name) => [name, this.hash(name)]));
  }

  private compute(input: string): string {
    const split = input.indexOf(':');
    const name = input.slice(split + 1);
    switch (input.slice(0, split)) {
      case 'code':
        return digest(...findFiles(CODE).flatMap((file) => [file, hashFile(file)]));
      case 'shaders':
        return digest(...findFiles(['src/**/*.wgsl']).flatMap((file) => [file, hashFile(file)]));
      case 'content':
        return digest(JSON.stringify(this.content.peek(name)) ?? '');
      case 'listing':
        return digest(...this.content.list(name));
      case 'shader':
        return hashFile(`src/${name}`);
      case 'asset':
        return hashFile(`public/assets/${name}`);
      default:
        throw new Error(`不认识的输入 ${input}`);
    }
  }
}

/** 工作目录里会影响检查的文件有没有动过，只看大小和修改时间。检查前后各取一次，不一样说明中途改了。 */
export function stampFiles(): string {
  const stamps = findFiles(EVERYTHING).map((file) => {
    const { size, mtimeMs } = statSync(path.join(ROOT, file));
    return `${file} ${size} ${mtimeMs}`;
  });
  return digest(...stamps);
}

function findFiles(patterns: string[]): string[] {
  return globSync(patterns, { cwd: ROOT })
    .map((file) => file.replaceAll('\\', '/'))
    .sort();
}

function hashFile(file: string): string {
  try {
    return digest(readFileSync(path.join(ROOT, file)));
  } catch {
    return '';
  }
}

function digest(...parts: (string | Buffer)[]): string {
  const hash = createHash('sha1');
  for (const part of parts) hash.update(part).update('\0');
  return hash.digest('hex');
}
