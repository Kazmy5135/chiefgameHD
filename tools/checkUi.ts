/**
 * 像人一样打开网页用一遍：载入、换机位、停天气、下地走、藏界面、看怪物、显卡停了再重开，每步截一张图到 output/ui/。
 *   pnpm check:ui            跑源码
 *   pnpm check:ui --built    跑 pnpm build 的成品
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { Page } from 'playwright-core';
import { serveBuilt, serveSource, withBrowserPage } from './lib/page.ts';
import { ROOT } from './lib/paths.ts';

const LOAD_TIMEOUT_MS = 60_000;
const WALK_MS = 2500;
/** 字幕按整秒报时，等够两秒才看得出天气有没有停。 */
const PAUSE_CHECK_MS = 2000;
/** 界面卡住不响应的时间超过它，人会以为死机了。 */
const MAX_FREEZE_MS = 1000;

const { values } = parseArgs({ options: { built: { type: 'boolean', default: false } } });
const out = path.join(ROOT, 'output/ui');
await mkdir(out, { recursive: true });

await withBrowserPage(
  values.built ? serveBuilt : serveSource,
  async (page, url) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    await page.setViewportSize({ width: 1600, height: 900 });
    await watchFreezes(page);
    await keepDevice(page);
    const started = performance.now();
    await page.goto(url);
    await page.screenshot({ path: path.join(out, '0_loading.png') });
    await waitUntilOpen(page);
    const freeze = await page.evaluate(() => Math.max(0, ...window.freezes));
    console.log(
      `载入 ${((performance.now() - started) / 1000).toFixed(1)} 秒，最长一次卡住 ${Math.round(freeze)} 毫秒`,
    );
    if (freeze > MAX_FREEZE_MS) problems.push(`载入时界面卡住了 ${Math.round(freeze)} 毫秒`);
    await page.waitForSelector('#loading', { state: 'hidden' });
    await snapshot(page, '1_start');

    await page.click('button:has-text("旧王桥拱")');
    await page.keyboard.press('Space');
    // 界面下一帧才刷新，截完图再读，免得读到上个机位的字
    await snapshot(page, '2_bridge_paused');
    const caption = await page.textContent('.caption');
    await page.waitForTimeout(PAUSE_CHECK_MS);
    expectThat(await page.textContent('.caption'), caption, '天气停住了');

    await page.keyboard.press('KeyG');
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(WALK_MS);
    await page.keyboard.up('KeyW');
    expectThat(await page.getAttribute('button:has-text("下地走")', 'aria-pressed'), 'true', '进入步行');
    await snapshot(page, '3_walk');

    await page.keyboard.press('KeyH');
    expectThat(await page.isVisible('#hud'), false, '界面藏起来了');
    await snapshot(page, '4_hidden');
    await page.keyboard.press('KeyH');
    // 走路时鼠标锁在画面里，点不到按钮；换回机位就放开
    await page.keyboard.press('Digit1');

    await visitGallery(page);
    if (problems.length > 0) throw new Error(`页面有问题：\n${problems.join('\n')}`);
    await loseDevice(page);
  },
  { isFirstVisit: true },
);
console.log(`界面正常，截图在 ${out}`);

/** 从正式场景进展台，换一只怪、换一个动作、转个角度，再回来。 */
async function visitGallery(page: Page): Promise<void> {
  await page.click('button:has-text("看怪物")');
  await page.waitForURL(/scene=creature_stage/);
  await waitUntilOpen(page);
  await page.waitForSelector('#loading', { state: 'hidden' });
  await page.click('button:text-is("老汽包")');
  await page.click('button:text-is("伸手摸人")');
  expectThat(await page.getAttribute('button:text-is("伸手摸人")', 'aria-pressed'), 'true', '换了怪和动作');
  await snapshot(page, '5_gallery');
  await page.mouse.move(800, 300);
  await page.mouse.down();
  await page.mouse.move(1100, 260, { steps: 5 });
  await page.mouse.up();
  await page.mouse.wheel(0, -400);
  await snapshot(page, '6_gallery_turned');
  await page.click('button:has-text("回沸雨檐城")');
  await page.waitForURL((address) => !address.search.includes('scene='));
  await waitUntilOpen(page);
  expectThat(await page.isVisible('button:has-text("大穹顶")'), true, '回到正式场景');
}

/** 玩着玩着显卡停了：要盖住画面说清原因，点一下能重新打开。 */
async function loseDevice(page: Page): Promise<void> {
  await page.evaluate(() => window.gpuDevice!.destroy());
  await page.waitForSelector('#loading.failed', { timeout: LOAD_TIMEOUT_MS });
  expectThat((await page.textContent('#loading-status'))?.startsWith('显卡停止响应了'), true, '说了显卡停了');
  await snapshot(page, '7_device_lost');
  await page.click('button:has-text("重新打开")');
  await page.waitForSelector('#loading.failed', { state: 'detached' });
  await waitUntilOpen(page);
}

async function waitUntilOpen(page: Page): Promise<void> {
  await page.waitForSelector('#loading.done, #loading.failed', {
    state: 'attached',
    timeout: LOAD_TIMEOUT_MS,
  });
  expectThat(await page.isVisible('#loading.failed'), false, '载入成功');
}

async function snapshot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
}

/** 留下页面用的显卡设备，好让它停掉。 */
async function keepDevice(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const { prototype } = GPUAdapter;
    const request = prototype.requestDevice;
    prototype.requestDevice = async function (...options) {
      window.gpuDevice = await request.apply(this, options);
      return window.gpuDevice;
    };
  });
}

/** 记下主线程每次超过 50 毫秒的停顿。 */
async function watchFreezes(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.freezes = [];
    const observer = new PerformanceObserver((list) => {
      window.freezes.push(...list.getEntries().map(({ duration }) => duration));
    });
    observer.observe({ type: 'longtask', buffered: true });
  });
}

function expectThat(actual: unknown, expected: unknown, meaning: string): void {
  if (actual !== expected) throw new Error(`${meaning}？应当是 ${String(expected)}，实际 ${String(actual)}`);
  console.log(`通过：${meaning}`);
}

declare global {
  interface Window {
    freezes: number[];
    gpuDevice?: GPUDevice;
  }
}
