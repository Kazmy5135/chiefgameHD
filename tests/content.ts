import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ContentLibrary } from '../src/engine/content/contentLibrary.ts';

const ROOT = path.resolve(import.meta.dirname, '../content');

/** 从磁盘读全部配置，不经过浏览器。 */
export function loadContent(): ContentLibrary {
  const files = globSync('**/*.json', { cwd: ROOT }).map((file): [string, unknown] => [
    file.replaceAll('\\', '/').replace(/\.json$/, ''),
    JSON.parse(readFileSync(path.join(ROOT, file), 'utf8')),
  ]);
  return new ContentLibrary(new Map(files));
}
