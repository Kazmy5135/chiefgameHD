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
    await watchPipelines(page);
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
    await warmUp(page);
    await report(page, '正式场景', changes);

    const byScene = Map.groupBy(listExhibits(readContent()), ({ scene }) => scene);
    for (const [scene, creatures] of byScene) {
      await openScene(page, url, { scene, quality: 'high', seed: 1 });
      await warmUp(page);
      const entrances = creatures.map(({ id, items }) => ({ creature: id, show: items[0].label }));
      await report(page, `${scene} 第一次出怪`, entrances);
    }
  },
  { isFirstVisit: true },
);

/** 先播一会儿，开场的卡顿不算进第一项。 */
async function warmUp(page: Page): Promise<void> {
  await play(page, { weatherTime: 30 });
  await page.evaluate(() => window.takePipelines());
}

function play(page: Page, change: LiveChange): Promise<LiveReport> {
  const request = { change, seconds: SECONDS_PER_CHANGE };
  return page.evaluate(({ change, seconds }) => window.automation!.playLive(change, seconds), request);
}

async function report(page: Page, title: string, changes: readonly LiveChange[]): Promise<void> {
  console.log(`\n${title}：换完以后最长的一次停顿`);
  for (const change of changes) {
    const { worst, at, frames } = await play(page, change);
    const label = Object.values(change).join(' ');
    console.log(
      `${worst.toFixed(0).padStart(6)} 毫秒  ${label}（第 ${at.toFixed(0)} 毫秒，共 ${frames} 帧）`,
    );
    const late = await page.evaluate(() => window.takePipelines());
    if (late.length > 0)
      console.log(`           现编了 ${late.length} 条管线：${[...new Set(late)].join('、')}`);
  }
}

/** 记下每条新建的管线。进场以后才建的，就是没有提前编好的。 */
async function watchPipelines(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let created: string[] = [];
    const device = GPUDevice.prototype as unknown as Record<string, (desc: { label?: string }) => unknown>;
    for (const kind of ['Compute', 'Render'])
      for (const name of [`create${kind}Pipeline`, `create${kind}PipelineAsync`]) {
        const create = device[name];
        device[name] = function (desc) {
          created.push(desc.label ?? '没有名字');
          return create.call(this, desc);
        };
      }
    window.takePipelines = () => {
      const taken = created;
      created = [];
      return taken;
    };
  });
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
    takePipelines: () => string[];
    loadingWatch: () => { total: number; longestTask: number; longestGap: number };
  }
}
