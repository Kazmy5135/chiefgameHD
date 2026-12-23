/** 把 WGSL 和 JSON 配置打进包里，并接上开发时的热更新。 */
import { ContentLibrary, type Engine } from '#engine';

const shaderModules = import.meta.glob<string>('/src/**/*.wgsl', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const contentModules = import.meta.glob('/content/**/*.json', { import: 'default', eager: true });

export const shaderSources: ReadonlyMap<string, string> = new Map(
  Object.entries(shaderModules).map(([path, source]) => [path.replace('/src/', ''), source]),
);

export const content = new ContentLibrary(
  new Map(
    Object.entries(contentModules).map(([path, data]) => [path.replace(/^\/content\/|\.json$/g, ''), data]),
  ),
);

/** 改 WGSL 立即生效，出错时保留旧画面；改别的文件由 Vite 整页刷新。 */
export function enableShaderReload(engine: Engine): void {
  import.meta.hot?.on('shader:update', ({ path, source }: { path: string; source: string }) => {
    void engine.shaders.update(new Map([[path, source]]));
  });
}
