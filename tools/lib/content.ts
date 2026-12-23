import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ContentLibrary } from '../../src/engine/content/contentLibrary.ts';
import { ROOT } from './paths.ts';

const CONTENT = path.join(ROOT, 'content');

/** 从磁盘读全部配置文件，不经过浏览器。 */
export function readContentFiles(): ReadonlyMap<string, unknown> {
  const files = globSync('**/*.json', { cwd: CONTENT }).map((file): [string, unknown] => [
    file.replaceAll('\\', '/').replace(/\.json$/, ''),
    JSON.parse(readFileSync(path.join(CONTENT, file), 'utf8')),
  ]);
  return new Map(files);
}

/** 场景和预制体里写的什么模型就是什么模型，没有换过套装。 */
export function readContent(): ContentLibrary {
  return new ContentLibrary(readContentFiles());
}
