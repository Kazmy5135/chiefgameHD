/** 把 WGSL 和 JSON 配置打进包里，并接上开发时的热更新。 */
import { ContentLibrary, type Engine } from '#engine';
import { z } from 'zod';
import { applyModelSet } from './modelSet.ts';

const shaderModules = import.meta.glob<string>('/src/**/*.wgsl', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const contentModules = import.meta.glob('/content/**/*.json', { import: 'default', eager: true });

export const shaderSources: ReadonlyMap<string, string> = new Map(
  Object.entries(shaderModules).map(([path, source]) => [path.replace('/src/', ''), source]),
);

const contentFiles: ReadonlyMap<string, unknown> = new Map(
  Object.entries(contentModules).map(([path, data]) => [path.replace(/^\/content\/|\.json$/g, ''), data]),
);

/** 打开页面先进哪个场景、玩哪一关，写在 content/start.json 里。 */
const start = z.strictObject({ scene: z.string(), level: z.string() }).parse(contentFiles.get('start'));
export const START_SCENE = start.scene;
export const START_LEVEL = start.level;

/** 全部配置，模型已经换成指定的那一套。 */
export function openContent(modelSet?: string): ContentLibrary {
  return new ContentLibrary(applyModelSet(contentFiles, modelSet));
}

/** 改 WGSL 立即生效，出错时保留旧画面；改别的文件由 Vite 整页刷新。 */
export function enableShaderReload(engine: Engine): void {
  import.meta.hot?.on('shader:update', ({ path, source }: { path: string; source: string }) => {
    void engine.shaders.update(new Map([[path, source]]));
  });
}
