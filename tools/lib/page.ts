import os from 'node:os';
import path from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import { createServer, preview } from 'vite';
import type { Automation } from '../../src/app/automation.ts';
import { shouldYieldGpu, withGpuLock, type GpuJob } from './gpuLock.ts';
import { ROOT } from './paths.ts';

const START_TIMEOUT_MS = 60_000;
/** 各工作树共用。Chrome 把编好的管线存在里面，第一张图从六七秒降到一秒内；只有拿着显卡锁的能用。 */
const PROFILE_DIRECTORY = path.join(os.tmpdir(), 'chiefgame-chrome');

export interface BrowserOptions {
  readonly job?: GpuJob;
  /** 像第一次来的人那样，什么缓存都没有。量载入和卡顿时用。 */
  readonly isFirstVisit?: boolean;
}

export interface PageOptions {
  readonly scene: string;
  readonly quality: string;
  readonly seed: number;
  /** 用哪一套模型；省略时用配置里写的。 */
  readonly models?: string;
}

/** 起一个临时服务和一个无头 Chrome，打开场景，做完就关。用真显卡，不弹窗。 */
export function withScenePage<T>(
  options: PageOptions,
  work: (page: Page) => Promise<T>,
  job?: GpuJob,
): Promise<T> {
  const openAndWork = async (page: Page, url: string): Promise<T> => {
    await openScene(page, url, options);
    return work(page);
  };
  return withBrowserPage(serveSource, openAndWork, { job });
}

/** 一段段做的活，如录好几段像：每做完一段，有该排前面的在等就关掉浏览器让它先用，回头接着做。 */
export async function withScenePageInTurns<Item>(
  options: PageOptions,
  items: readonly Item[],
  work: (page: Page, item: Item) => Promise<void>,
  job: GpuJob = 'recording',
): Promise<void> {
  const remaining = [...items];
  const takeTurn = async (page: Page): Promise<void> => {
    do await work(page, remaining.shift()!);
    while (remaining.length > 0 && !shouldYieldGpu(job));
  };
  while (remaining.length > 0) await withScenePage(options, takeTurn, job);
}

/** 打开场景，等到可以截图。同一页可以接着打开别的场景。 */
export async function openScene(
  page: Page,
  url: string,
  { seed, models, ...options }: PageOptions,
): Promise<void> {
  const query = new URLSearchParams({ ...options, seed: String(seed), automated: '1' });
  if (models !== undefined) query.set('models', models);
  await page.goto(`${url}?${query}`);
  await waitUntilReady(page);
}

/** 排到显卡后起服务和浏览器，交出一个空白页和网址。 */
export function withBrowserPage<T>(
  serve: () => Promise<SiteServer>,
  work: (page: Page, url: string) => Promise<T>,
  { job, isFirstVisit = false }: BrowserOptions = {},
): Promise<T> {
  return withGpuLock(async () => {
    const server = await serve();
    const browser = await chromium.launchPersistentContext(isFirstVisit ? '' : PROFILE_DIRECTORY, {
      channel: 'chrome',
      headless: true,
      args: ['--enable-unsafe-webgpu', '--force-high-performance-gpu'],
    });
    try {
      const page = await browser.newPage();
      // 换网址会换进程，每次都要重设；设到一半页面关了就算了
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) raisePriority(browser).catch(() => undefined);
      });
      page.on('console', (message) => {
        if (message.type() === 'error') console.error(`[页面] ${message.text()}`);
      });
      return await work(page, server.url);
    } finally {
      await browser.close();
      await server.close();
    }
  }, job);
}

/**
 * 让浏览器的几个进程先用处理器。同一台机器上常有别的会话在跑测试和软件渲染，
 * 不这样主线程的毫秒数会翻几倍，占着显卡的时间也跟着变长。
 */
async function raisePriority(context: BrowserContext): Promise<void> {
  const session = await context.browser()?.newBrowserCDPSession();
  if (!session) return;
  const { processInfo } = await session.send('SystemInfo.getProcessInfo');
  for (const { id } of processInfo) {
    try {
      os.setPriority(id, os.constants.priority.PRIORITY_ABOVE_NORMAL);
    } catch {
      // 刚好退出了的进程
    }
  }
  await session.detach();
}

export interface SiteServer {
  readonly url: string;
  close(): Promise<void>;
}

/** 直接跑源码。 */
export async function serveSource(): Promise<SiteServer> {
  const server = await createServer({
    root: ROOT,
    logLevel: 'error',
    server: { port: 0, host: '127.0.0.1', watch: null, hmr: false, forwardConsole: false },
  });
  await server.listen();
  return { url: server.resolvedUrls!.local[0], close: () => server.close() };
}

/** 跑构建好的成品，先要 pnpm build。 */
export async function serveBuilt(): Promise<SiteServer> {
  const server = await preview({ root: ROOT, logLevel: 'error', preview: { port: 0, host: '127.0.0.1' } });
  return { url: server.resolvedUrls!.local[0], close: () => server.close() };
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
