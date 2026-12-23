import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** 改 WGSL 时只把新源码推给页面，不整页刷新。 */
function shaderReload(): Plugin {
  return {
    name: 'shader-reload',
    async handleHotUpdate({ file, server }) {
      if (!file.endsWith('.wgsl')) return undefined;
      const source = await readFile(file, 'utf8');
      const relative = path.relative(path.join(server.config.root, 'src'), file).replaceAll('\\', '/');
      server.ws.send('shader:update', { path: relative, source });
      return [];
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [shaderReload()],
  build: { target: 'es2024', chunkSizeWarningLimit: 2000 },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    maxWorkers: 4,
    // 怪物的测试一条要模拟几分钟，几个会话一起跑时默认的 5 秒不够
    // 只用来发现卡死；几个会话同时跑时，最慢的模拟测试要二三十秒
    testTimeout: 60_000,
  },
});
