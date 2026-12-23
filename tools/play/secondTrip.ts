import type { Page } from 'playwright-core';
import { lookAt } from './wholeGame.ts';

/** 再来一趟走这么久，每隔几秒看一眼，秒。 */
const WALK_SECONDS = 20;
const LOOK_EVERY = 5;
/** 自动试玩这么久至少该走出这么远，米。 */
const LEAST_WALK = 10;
/** 重来要重新载入场景，模型都在内存里，不该等这么久。 */
const RESTART_TIMEOUT_MS = 20_000;

/**
 * 接着上一趟：时间用完的那一刻正好倒下，输着结账，不刷新页面再来一趟。
 * 倒下和结账撞在同一步最容易留下没收的画面，所以专门这样输。返回哪里有毛病。
 */
export async function loseThenRetry(page: Page, images: string): Promise<string[]> {
  if ((await modeOf(page)) === 'settled') await retry(page);
  await page.evaluate(() => {
    const { director, wounds } = window.playSession!['parts']!;
    director.timeLeft = 0;
    wounds.health = 0;
  });
  await page.waitForFunction(() => window.playSession!.state.mode === 'settled');
  const outcome = await page.evaluate(() => window.playSession!.state.settlement?.outcome);
  if (outcome !== 'collapsed') return [`时间用完了却没算输：${outcome}`];

  await retry(page);
  const problems: string[] = [];
  const start = await positionOf(page);
  for (let at = LOOK_EVERY; at <= WALK_SECONDS && problems.length === 0; at += LOOK_EVERY) {
    await page.waitForTimeout(LOOK_EVERY * 1000);
    const name = `retry_${String(at).padStart(2, '0')}`;
    problems.push(...(await lookAt(page, images, name, { mustBeLit: true })));
  }
  if (problems.length > 0) return problems;

  const end = await positionOf(page);
  const walked = Math.hypot(end[0] - start[0], end[2] - start[2]);
  return walked < LEAST_WALK ? [`再来一趟走不动，只走了 ${walked.toFixed(1)} 米`] : [];
}

async function retry(page: Page): Promise<void> {
  await page.click('button:has-text("再来一趟")');
  await page.waitForFunction(() => window.playSession!.state.mode === 'playing', undefined, {
    timeout: RESTART_TIMEOUT_MS,
  });
}

function modeOf(page: Page): Promise<string> {
  return page.evaluate(() => window.playSession!.state.mode);
}

function positionOf(page: Page): Promise<number[]> {
  return page.evaluate(() => [...window.playSession!.state.hunter.position]);
}
