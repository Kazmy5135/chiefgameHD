import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './paths.ts';

const SOURCES = path.join(ROOT, 'src');

/** 从磁盘读全部 WGSL，不经过浏览器。路径从 src/ 算起。 */
export function readShaders(): ReadonlyMap<string, string> {
  return new Map(
    globSync('**/*.wgsl', { cwd: SOURCES }).map((file) => [
      file.replaceAll('\\', '/'),
      readFileSync(path.join(SOURCES, file), 'utf8'),
    ]),
  );
}
