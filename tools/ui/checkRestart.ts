/**
 * 一趟怎么结束，都不许把东西留到下一趟，不用显卡：
 *   node tools/ui/checkRestart.ts
 * 赢了、倒下时时间用完、站着时时间用完、暂停里放弃，各走「再来」和「回标题再进」，界面要和第一次进来一模一样。
 */
import type { Page } from 'playwright-core';
import type { GameMode } from '#game';
import { untilRehearsed, withPreview } from './browser.ts';

type Ending = 'won' | 'collapsedDown' | 'collapsedUp' | 'quitDown';
const ENDINGS: Readonly<Record<Ending, string>> = {
  won: '赢了',
  collapsedDown: '倒下时时间用完',
  collapsedUp: '站着时时间用完',
  quitDown: '倒着时暂停放弃',
};
/** 等界面跟上，也等一次性的动画开始。 */
const SETTLE_MS = 250;

await withPreview(async (page, url) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${url}?show=title`);
  await untilRehearsed(page);
  await press(page, '推门进去', 'playing');
  const first = await look(page);
  for (const [ending, name] of Object.entries(ENDINGS) as [Ending, string][]) {
    for (const isDirect of [true, false]) {
      await page.evaluate(makeMess);
      await page.waitForTimeout(SETTLE_MS);
      if ((await look(page)) === first) throw new Error('没弄乱，查不出东西');
      await page.evaluate(end, ending);
      await page.waitForTimeout(SETTLE_MS);
      await goAgain(page, ending, isDirect);
      const again = await look(page);
      const way = `${name}，${isDirect ? '再来' : '回标题再进'}`;
      if (again !== first) throw new Error(`${way}：和第一次进来不一样\n${firstDifference(first, again)}`);
      console.log(`通过：${way}`);
    }
  }
  if (errors.length > 0) throw new Error(errors.join('\n'));
});
console.log('上一趟的东西都没留下');

async function goAgain(page: Page, ending: Ending, isDirect: boolean): Promise<void> {
  const isQuit = ending === 'quitDown';
  if (isDirect) return press(page, isQuit ? '重来' : '再来一趟', 'playing', isQuit);
  await press(page, '回标题', 'title', isQuit);
  await press(page, '推门进去', 'playing');
}

/** 按下去，等到了 mode 再往下。刚放开的鼠标要过一秒多才锁得回来；暂停里的「重来」「回标题」要按两次，第二次时字已经变了。 */
async function press(page: Page, label: string, mode: GameMode, isTwice = false): Promise<void> {
  const button = page.locator('#game button:visible', { hasText: label });
  await button.focus();
  await page.keyboard.press('Enter');
  if (isTwice) await page.keyboard.press('Enter');
  await page.waitForFunction((wanted) => window.game.state.mode === wanted, mode, { timeout: 8000 });
  await page.waitForTimeout(SETTLE_MS);
}

/** 界面现在的样子：战斗那层和倒下那屏的全部内容，加上每一屏露没露。 */
function look(page: Page): Promise<string> {
  return page.evaluate(() => {
    const whole = [...document.querySelectorAll('.battle, .down-screen')].map((node) => node.outerHTML);
    const screens = [...document.querySelectorAll<HTMLElement>('#game > *')];
    return [...whole, ...screens.map(({ className, hidden }) => `${className} ${String(hidden)}`)].join('\n');
  });
}

/** 把战斗里会出的都弄出来：淋雨、挨打、血条、扛货牌、提示、台词、得了肉，最后倒下。在页面里跑。 */
function makeMess(): void {
  const { game } = window;
  game.show('king');
  const { hunter } = game.state;
  const carrying = { kind: 'king_arm', price: 1248, quality: 0.78, isHeavy: true };
  game.state = {
    ...game.state,
    hunter: { ...hunter, health: 12, isScalded: true, carrying },
    sky: { ...game.state.sky, stage: 'warning', rainIn: 3 },
    prompt: { verb: 'carve', progress: 0.5, position: [0, 0, 0] },
    timeLeft: 20,
  };
  game.events = [
    ...game.events,
    { type: 'tip', id: 'shelter' },
    { type: 'line', id: 'rift_low' },
    { type: 'gained', good: { ...carrying, kind: 'crab_fat' }, position: [0, 0, 0] },
  ];
}

/** 真的一局就是这样结束的：倒下扣光时间时，「倒下」和「结账」在同一帧到。在页面里跑。 */
function end(ending: Ending): void {
  const { game } = window;
  const down = [
    { type: 'dropped', good: game.state.hunter.carrying!, position: [0, 0, 0] },
    { type: 'down', position: [0, 0, 0] },
  ] as const;
  if (ending === 'quitDown') {
    game.events = down;
    // 倒下那一帧过了再暂停
    requestAnimationFrame(() => requestAnimationFrame(() => game.pause()));
    return;
  }
  const outcome = ending === 'won' ? 'delivered' : 'collapsed';
  const settlement = { outcome, goods: [], total: 0, deaths: 1, seconds: 1200 } as const;
  game.state = { ...game.state, mode: 'settled', settlement };
  game.events = [...(ending === 'collapsedDown' ? down : []), { type: 'settled', settlement }];
}

function firstDifference(a: string, b: string): string {
  const at = [...a].findIndex((letter, i) => letter !== b[i]);
  const from = Math.max(0, at - 80);
  return `第一次：…${a.slice(from, at + 160)}\n这一次：…${b.slice(from, at + 160)}`;
}
