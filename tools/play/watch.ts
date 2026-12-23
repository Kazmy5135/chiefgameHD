/**
 * 在真页面里从标题玩起，由自动试玩按键（只在页面里，不碰系统的鼠标键盘），隔几秒截一张图：
 *   node tools/play/watch.ts --seconds 60 --every 10
 *   node tools/play/watch.ts --seconds 240 --built      跑 pnpm build 的成品
 * 要排显卡的队，一次不要超过 5 分钟。截图在 output/watch/。
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { Page } from 'playwright-core';
import { serveBuilt, serveSource, withBrowserPage } from '../lib/page.ts';
import { ROOT } from '../lib/paths.ts';

const LOAD_TIMEOUT_MS = 90_000;

const { values } = parseArgs({
  options: {
    seconds: { type: 'string', default: '60' },
    every: { type: 'string', default: '10' },
    quality: { type: 'string', default: 'high' },
    built: { type: 'boolean', default: false },
  },
});
const out = path.join(ROOT, 'output/watch');
await mkdir(out, { recursive: true });

await withBrowserPage(
  values.built ? serveBuilt : serveSource,
  async (page, url) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${url}?pilot&quality=${values.quality}`);
    await page.waitForSelector('#loading.done, #loading.failed', {
      state: 'attached',
      timeout: LOAD_TIMEOUT_MS,
    });
    const failure = await page.evaluate(() => window.startupError);
    if (failure) throw new Error(`页面启动失败：${failure}`);
    await page.waitForSelector('#loading', { state: 'hidden' });
    await page.screenshot({ path: path.join(out, '00_title.png') });
    await page.click('button:has-text("推门进去")');
    const every = Number(values.every);
    for (let at = every; at <= Number(values.seconds); at += every) {
      await page.waitForTimeout(every * 1000);
      await page.screenshot({ path: path.join(out, `${String(at).padStart(3, '0')}.png`) });
      const { mode, line } = await describe(page);
      console.log(`${at} 秒：${line}`);
      if (mode === 'settled') break;
    }
    if (problems.length > 0) throw new Error(`页面有问题：\n${problems.join('\n')}`);
  },
  { job: 'check' },
);
console.log(`截图在 ${out}`);

function describe(page: Page): Promise<{ mode: string; line: string }> {
  return page.evaluate(() => {
    const { mode, stage, objective, hunter, money, deaths, elapsed } = window.playSession!.state;
    const at = [...hunter.position].map((value) => value.toFixed(1)).join(', ');
    const line = `${mode} ${stage} ${objective} 在 (${at}) 血 ${hunter.health.toFixed(0)} 货 ${money} 倒 ${deaths} 次，玩了 ${elapsed.toFixed(0)} 秒`;
    return { mode, line };
  });
}
