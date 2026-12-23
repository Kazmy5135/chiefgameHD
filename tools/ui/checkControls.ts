/**
 * 像人一样用键盘和鼠标走一遍界面，不用显卡：
 *   node tools/ui/checkControls.ts
 * 查：键盘走完全部菜单、鼠标锁定和 Esc 的进出、设置和提示记在本机、战斗界面每帧花多久。
 */
import path from 'node:path';
import type { Page } from 'playwright-core';
import { TEXTS } from '../../src/app/ui/game/texts.ts';
import { ROOT } from '../lib/paths.ts';
import { untilRehearsed, withPreview } from './browser.ts';

/** 界面每帧最多花这么久，毫秒。 */
const FRAME_BUDGET = 0.5;
const MEASURED_FRAMES = 200;

await withPreview(async (page, url) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${url}?show=title`);
  await untilRehearsed(page);
  await focusOn(page, '推门进去');

  await page.keyboard.press('ArrowDown');
  await focusOn(page, '参观');
  await page.keyboard.press('KeyW');
  await page.keyboard.press('Enter');
  await modeIs(page, 'playing');
  await expectThat(page, () => document.pointerLockElement?.id === 'view', '进门就锁住鼠标');

  await pauseByEscape(page);
  await focusOn(page, '继续');
  await expectThat(page, () => !document.pointerLockElement, '暂停时鼠标放开');
  await page.keyboard.press('Enter');
  await modeIs(page, 'playing');
  await expectThat(page, () => document.pointerLockElement?.id === 'view', '继续以后又锁住');

  await pauseByEscape(page);
  await changeSettings(page);
  await restartTwice(page);

  await pauseByEscape(page);
  await page.keyboard.press('KeyS');
  await page.keyboard.press('KeyS');
  await focusOn(page, '回标题');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await modeIs(page, 'title');

  await page.evaluate(() => window.game.show('good'));
  await focusOn(page, '再来一趟');
  await page.keyboard.press('Enter');
  await modeIs(page, 'playing');

  await buryKing(page);
  await learnTip(page);
  await measureFrames(page);
  await openWithoutGpu(page, new URL('/', url).href);
  if (errors.length > 0) throw new Error(errors.join('\n'));
});
console.log('界面操作都正常');

/** 锁着鼠标时 Esc 归浏览器，自动化按不到那一层，用放开鼠标代替；没锁时直接按。 */
async function pauseByEscape(page: Page): Promise<void> {
  await page.evaluate(() => document.exitPointerLock());
  await modeIs(page, 'paused');
}

async function changeSettings(page: Page): Promise<void> {
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowLeft');
  await expectThat(
    page,
    () => JSON.parse(localStorage.getItem('chiefgame.settings')!).volume === 0.75,
    '键盘能调音量，记在本机',
  );
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp');
}

async function restartTwice(page: Page): Promise<void> {
  await focusOn(page, '继续');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await modeIs(page, 'paused');
  await page.keyboard.press('Enter');
  await modeIs(page, 'playing');
  await expectThat(page, () => window.game.log.at(-1) === 'restart', '重来要按两次');
}

/** 旧王死了，血条先留一下再收；再来一趟碰上活的又出来。 */
async function buryKing(page: Page): Promise<void> {
  const isShown = (): boolean => document.querySelector<HTMLElement>('.boss')!.hidden === false;
  await page.evaluate(() => window.game.show('dead'));
  await page.waitForTimeout(1000);
  await expectThat(page, isShown, '旧王刚死，血条还在');
  await page.waitForTimeout(2200);
  await expectThat(
    page,
    () => document.querySelector<HTMLElement>('.boss')!.hidden === true,
    '过几秒血条收掉',
  );
  await page.evaluate(() => window.game.show('king'));
  await page.waitForTimeout(100);
  await expectThat(page, isShown, '活的旧王又有血条');
}

async function learnTip(page: Page): Promise<void> {
  await page.evaluate(() => window.game.show('carve'));
  await page.waitForSelector('.tip.shown');
  await page.evaluate(() => localStorage.setItem('chiefgame.learned', '["carve"]'));
  await page.reload();
  await untilRehearsed(page);
  await page.evaluate(() => window.game.show('carve'));
  await expectThat(page, () => !document.querySelector('.tip.shown'), '学会了的提示不再出');
}

async function measureFrames(page: Page): Promise<void> {
  const mean = await page.evaluate(async (frames) => {
    window.game.show('king');
    window.costs.length = 0;
    while (window.costs.length < frames) await new Promise(requestAnimationFrame);
    return window.costs.reduce((sum, cost) => sum + cost, 0) / window.costs.length;
  }, MEASURED_FRAMES);
  console.log(`界面每帧 ${mean.toFixed(3)} 毫秒`);
  if (mean > FRAME_BUDGET) throw new Error(`界面每帧超过 ${FRAME_BUDGET} 毫秒`);
}

/** 打不开的时候要说清该怎么办：没有显卡，浏览器不认 WebGPU。 */
async function openWithoutGpu(page: Page, url: string): Promise<void> {
  const expectAdvice = async (advice: string, name: string): Promise<void> => {
    await page.goto(url);
    await page.waitForSelector('#loading.failed', { timeout: 60_000 });
    const said = await page.textContent('#loading-status');
    if (!said?.startsWith(advice)) throw new Error(`打不开时说的是「${said}」`);
    await page.screenshot({ path: path.join(ROOT, `output/ui-mock/${name}.jpg`), type: 'jpeg' });
    console.log(`通过：${said}`);
  };
  await expectAdvice(TEXTS.loading.gpu, 'no_gpu');
  await page.addInitScript(() => Reflect.deleteProperty(Navigator.prototype, 'gpu'));
  await expectAdvice(TEXTS.loading.browser, 'no_webgpu');
}

async function modeIs(page: Page, mode: string): Promise<void> {
  await page.waitForFunction((wanted) => window.game.state.mode === wanted, mode, { timeout: 5000 });
  // 界面下一帧才跟上
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

async function focusOn(page: Page, label: string): Promise<void> {
  await page.waitForFunction((wanted) => document.activeElement?.textContent === wanted, label, {
    timeout: 5000,
  });
  console.log(`通过：键盘停在「${label}」`);
}

async function expectThat(page: Page, isTrue: () => boolean, meaning: string): Promise<void> {
  if (!(await page.evaluate(isTrue))) throw new Error(`没做到：${meaning}`);
  console.log(`通过：${meaning}`);
}
