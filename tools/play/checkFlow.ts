/**
 * 像人一样按键玩一小段：标题 → 推门 → 走、转镜头、抡锤 → 暂停、继续 → 重来 → 回标题，都不刷新网页。
 *   node tools/play/checkFlow.ts            跑源码
 *   node tools/play/checkFlow.ts --built    跑 pnpm build 的成品
 * 按键只发给无头浏览器，不碰系统的鼠标键盘。每步一张图，在 output/flow/。
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { Page } from 'playwright-core';
import { serveBuilt, serveSource, withBrowserPage } from '../lib/page.ts';
import { ROOT } from '../lib/paths.ts';

const LOAD_TIMEOUT_MS = 90_000;
/** 重来要重新载入场景，模型都在内存里，不该等这么久。 */
const RESTART_TIMEOUT_MS = 20_000;

const { values } = parseArgs({
  options: { built: { type: 'boolean', default: false }, quality: { type: 'string', default: 'high' } },
});
const out = path.join(ROOT, 'output/flow');
await mkdir(out, { recursive: true });

interface Moment {
  readonly mode: string;
  readonly position: readonly number[];
  readonly yaw: number;
  readonly elapsed: number;
  readonly action: string;
}

const look = (page: Page): Promise<Moment> =>
  page.evaluate(() => {
    const { state, controls } = window.playSession!;
    const { mode, hunter, elapsed } = state;
    return {
      mode,
      position: [...hunter.position],
      yaw: controls.intent.yaw,
      elapsed,
      action: hunter.action.name,
    };
  });
const until = (page: Page, mode: string, timeout = 5000): Promise<unknown> =>
  page.waitForFunction((wanted) => window.playSession?.state.mode === wanted, mode, { timeout });
const free = (page: Page): Promise<unknown> =>
  page.waitForFunction(() => window.playSession?.view === undefined, undefined, { timeout: 10_000 });

await withBrowserPage(
  values.built ? serveBuilt : serveSource,
  async (page, url) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${url}?quality=${values.quality}`);
    await page.waitForSelector('#loading.done, #loading.failed', {
      state: 'attached',
      timeout: LOAD_TIMEOUT_MS,
    });
    await page.waitForSelector('#loading', { state: 'hidden' });
    const save = (name: string): Promise<Buffer> => page.screenshot({ path: path.join(out, `${name}.png`) });

    await page.click('button:has-text("推门进去")');
    await until(page, 'playing');
    for (const at of [1, 2, 3]) {
      await page.waitForTimeout(900);
      await save(`1_enter_${at}`);
    }
    await free(page);
    const before = await look(page);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1500);
    await page.keyboard.up('KeyW');
    const walked = await look(page);
    expectThat(gap(before.position, walked.position) > 2.5, '按住 W 走得动');
    await page.mouse.move(700, 360);
    await page.mouse.move(900, 330, { steps: 4 });
    await page.waitForTimeout(200);
    expectThat(Math.abs((await look(page)).yaw - walked.yaw) > 0.1, '鼠标转得动镜头');
    await page.mouse.down();
    await page.waitForTimeout(180);
    expectThat((await look(page)).action.startsWith('swing'), '左键抡锤');
    await save('2_swing');
    await page.mouse.up();

    await page.keyboard.press('Escape');
    // 无头浏览器里 Esc 不会替人松开鼠标，界面靠它松开才暂停
    await page.evaluate(() => document.exitPointerLock());
    await until(page, 'paused');
    const { elapsed } = await look(page);
    await page.waitForTimeout(700);
    expectThat((await look(page)).elapsed === elapsed, '暂停时时间不走');
    await save('3_paused');
    await page.click('button:has-text("继续")');
    await until(page, 'playing');

    await page.evaluate(() => document.exitPointerLock());
    await until(page, 'paused');
    // 会丢掉这一趟的按钮要按两下
    await page.click('button:has-text("重来")');
    await page.click('button:has-text("重来")');
    await page.waitForFunction(
      () => window.playSession!.state.mode === 'playing' && window.playSession!.state.elapsed < 3,
      undefined,
      { timeout: RESTART_TIMEOUT_MS },
    );
    await free(page);
    await save('4_restarted');
    expectThat((await look(page)).position[2] > 20, '重来回到门口');

    await page.evaluate(() => document.exitPointerLock());
    await until(page, 'paused');
    await page.click('button:has-text("回标题")');
    await page.click('button:has-text("回标题")');
    await until(page, 'title', RESTART_TIMEOUT_MS);
    await page.waitForTimeout(1500);
    await save('5_title');
    if (problems.length > 0) throw new Error(`页面有问题：\n${problems.join('\n')}`);
  },
  { job: 'check' },
);
console.log(`一局的开关都正常，截图在 ${out}`);

function gap(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0] - b[0], a[2] - b[2]);
}

function expectThat(isTrue: boolean, meaning: string): void {
  if (!isTrue) throw new Error(`没做到：${meaning}`);
  console.log(`通过：${meaning}`);
}
