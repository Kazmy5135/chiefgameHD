import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: { target: 'es2024', chunkSizeWarningLimit: 2000 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node', maxWorkers: 4 },
});
