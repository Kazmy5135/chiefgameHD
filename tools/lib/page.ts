import path from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';
import type { Automation } from '../../src/app/automation.ts';
import { withGpuLock } from './gpuLock.ts';

export const ROOT = path.resolve(import.meta.dirname, '../..');
const START_TIMEOUT_MS = 60_000;

export interface PageOptions {
  readonly scene: string;
  readonly quality: string;
  readonly seed: number;
}

/** 起一个临时服务和一个无头 Chrome，打开场景，做完就关。用真显卡，不弹窗。 */
export function withScenePage<T>(options: PageOptions, work: (page: Page) => Promise<T>): Promise<T> {
  return withGpuLock(async () => {
    const server = await createServer({
      root: ROOT,
      logLevel: 'error',
      server: { port: 0, host: '127.0.0.1', watch: null, hmr: false, forwardConsole: false },
    });
    await server.listen();
    const browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--enable-unsafe-webgpu', '--force-high-performance-gpu'],
    });
    try {
      const page = await browser.newPage();
      page.on('console', (message) => {
        if (message.type() === 'error') console.error(`[页面] ${message.text()}`);
      });
      const query = new URLSearchParams({ ...options, seed: String(options.seed), automated: '1' });
      await page.goto(`${server.resolvedUrls!.local[0]}?${query}`);
      await waitUntilReady(page);
      return await work(page);
    } finally {
      await browser.close();
      await server.close();
    }
  });
}

async function waitUntilReady(page: Page): Promise<void> {
  const isSettled = (): boolean => window.automation !== undefined || window.startupError !== undefined;
  await page.waitForFunction(isSettled, undefined, { timeout: START_TIMEOUT_MS });
  const failure = await page.evaluate(() => window.startupError);
  if (failure) throw new Error(`页面启动失败：${failure}`);
}

/** 确认用的是真显卡，返回它的名字。 */
export async function requireHardwareAdapter(page: Page): Promise<string> {
  const adapter: Automation['adapter'] = await page.evaluate(() => window.automation!.adapter);
  const name = [adapter.vendor, adapter.architecture, adapter.description].filter(Boolean).join(' ');
  const isSoftware = adapter.isFallback || /swiftshader|basic render|warp|llvmpipe/i.test(name);
  if (isSoftware || !name) throw new Error(`没有用上真显卡，当前适配器：${name || '未知'}`);
  return name;
}

export async function captureShot(
  page: Page,
  request: Parameters<Automation['capture']>[0],
): Promise<Buffer> {
  const url = await page.evaluate((options) => window.automation!.capture(options), request);
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

/** 有校验错误或着色器错误就抛出。 */
export async function requireNoErrors(page: Page): Promise<void> {
  const errors = await page.evaluate(() => window.automation!.errors());
  if (errors.length > 0)
    throw new Error(`显卡报了 ${errors.length} 个错误\n${errors.slice(0, 10).join('\n')}`);
}
