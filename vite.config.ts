import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { thirdPartyNotices } from './tools/lib/thirdParty.ts';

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

/** 第三方软件的许可证要求随成品附上原文。 */
function thirdPartyFile(): Plugin {
  return {
    name: 'third-party-file',
    apply: 'build',
    generateBundle() {
      const source = thirdPartyNotices(import.meta.dirname);
      this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY.txt', source });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [shaderReload(), thirdPartyFile()],
  build: { target: 'es2024', chunkSizeWarningLimit: 2000 },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    maxWorkers: 4,
    // 只用来发现卡死：怪物的测试一条要模拟几分钟，几个会话一起跑时得花二三十秒
    testTimeout: 60_000,
  },
});
