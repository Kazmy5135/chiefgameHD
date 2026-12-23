import { chromium, type Page } from 'playwright-core';
import type { GameControls, GameEvent, GameState } from '#game';
import { serveSource } from '../lib/page.ts';

/** 打开界面预览页。不用显卡，所以不排显卡的队。 */
export async function withPreview(work: (page: Page, url: string) => Promise<void>): Promise<void> {
  const server = await serveSource();
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-gpu'] });
  try {
    await work(await browser.newPage(), `${server.url}tools/ui/preview.html`);
  } finally {
    await browser.close();
    await server.close();
  }
}

/** 等揭幕前摆的那一遍撤掉，见 src/app/ui/game/rehearsal.ts；它和真的长得一样，会被一起选中。 */
export async function untilRehearsed(page: Page): Promise<void> {
  await page.waitForSelector('.rehearsal', { state: 'detached' });
}

declare global {
  interface Window {
    /** 假玩法，见 preview.ts。 */
    game: Pick<GameControls, 'pause'> & {
      readonly log: string[];
      state: GameState;
      events: readonly GameEvent[];
      show(name: string): void;
    };
    /** 界面每帧花了多久，毫秒。 */
    costs: number[];
  }
}
