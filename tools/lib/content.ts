import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ContentLibrary } from '../../src/engine/content/contentLibrary.ts';
import { ROOT } from './paths.ts';

const CONTENT = path.join(ROOT, 'content');

/** 从磁盘读全部配置，不经过浏览器。 */
export function readContent(): ContentLibrary {
  const files = globSync('**/*.json', { cwd: CONTENT }).map((file): [string, unknown] => [
    file.replaceAll('\\', '/').replace(/\.json$/, ''),
    JSON.parse(readFileSync(path.join(CONTENT, file), 'utf8')),
  ]);
  return new ContentLibrary(new Map(files));
}
