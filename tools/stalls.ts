/**
 * 量玩的时候会不会卡：从点开到能玩，和进场后第一次换机位、下雨、出怪、放特效。
 *   pnpm stalls
 * 受别的程序影响；同一处比两个版本时，各跑两三次。
 */
import type { Page } from 'playwright-core';
import type { LiveChange } from '../src/app/automation.ts';
import type { LiveReport } from '../src/app/liveProbe.ts';
import { listExhibits } from '../src/plugins/creatures/index.ts';
import { readContent } from './lib/content.ts';
import { openScene, serveSource, withBrowserPage } from './lib/page.ts';

const LOAD_TIMEOUT_MS = 60_000;
const SECONDS_PER_CHANGE = 2;
const SHOTS = ['02_rain', '03_belly', '04_bridge', '05_aerial', '01_dry'];
/** 刚好落在晴、第一滴雨、雨墙到、暴雨、收雨。 */
const WEATHER_TIMES = [30, 60, 65, 76, 88];

await withBrowserPage(
  serveSource,
  async (page, url) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await watchLoading(page);
    await page.goto(url);
    await page.waitForSelector('#loading.done, #loading.failed', {
      state: 'attached',
      timeout: LOAD_TIMEOUT_MS,
    });
    if (await page.isVisible('#loading.failed')) throw new Error('页面没有载入成功');
    const { total, longestTask, longestGap } = await page.evaluate(() => window.loadingWatch());
    console.log(
      `从点开到能玩 ${(total / 1000).toFixed(1)} 秒；页面最长一次不响应 ${longestTask.toFixed(0)} 毫秒，` +
        `画面最长一次不动 ${longestGap.toFixed(0)} 毫秒`,
    );

    await openScene(page, url, { scene: 'scald_eaves', quality: 'high', seed: 1 });
    const changes: LiveChange[] = [
      ...SHOTS.map((shot) => ({ shot })),
      ...WEATHER_TIMES.map((weatherTime) => ({ weatherTime })),
    ];
    // 先播一会儿，开场的卡顿不算进第一项
    print('正式场景', (await play(page, [{ shot: '01_dry' }, ...changes])).slice(1));

    await openScene(page, url, { scene: 'creature_stage', quality: 'high', seed: 1 });
    const creatures = listExhibits(readContent()).map(({ id, items }) => ({
      creature: id,
      show: items[0].label,
    }));
    await play(page, [{ weatherTime: 30 }]);
    print('展台第一次出怪', await play(page, creatures));
  },
  { isFirstVisit: true },
);

function play(page: Page, changes: readonly LiveChange[]): Promise<LiveReport[]> {
  const request = { changes, seconds: SECONDS_PER_CHANGE };
  return page.evaluate((options) => window.automation!.playLive(options.changes, options.seconds), request);
}

function print(title: string, reports: readonly LiveReport[]): void {
  console.log(`\n${title}：换完以后最长的一次停顿`);
  for (const { label, worst, at, frames } of reports)
    console.log(
      `${worst.toFixed(0).padStart(6)} 毫秒  ${label}（第 ${at.toFixed(0)} 毫秒，共 ${frames} 帧）`,
    );
}

/** 从打开页面起，记主线程最长的一次占用，和最长多久没有新的一帧。 */
async function watchLoading(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let [longestTask, longestGap, previous] = [0, 0, 0];
    new PerformanceObserver((list) => {
      longestTask = Math.max(longestTask, ...list.getEntries().map(({ duration }) => duration));
    }).observe({ type: 'longtask', buffered: true });
    const tick = (now: number): void => {
      longestGap = Math.max(longestGap, now - previous);
      previous = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    window.loadingWatch = () => ({ total: performance.now(), longestTask, longestGap });
  });
}

declare global {
  interface Window {
    loadingWatch: () => { total: number; longestTask: number; longestGap: number };
  }
}
