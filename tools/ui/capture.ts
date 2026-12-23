/**
 * 界面截图，顺便查有没有字出了画面：假数据，静态图做底，不用显卡，不用排队。
 *   node tools/ui/capture.ts --dry a.png --rain b.png      底图是仓库里的相对路径，省略就是黑底
 *   node tools/ui/capture.ts --size 1280x720 --only title  只看一部分
 *   node tools/ui/capture.ts --plain-fonts                当这台电脑没装 Office 的字体，看备用的
 * 图在 output/ui-mock/。
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ROOT } from '../lib/paths.ts';
import { untilRehearsed, withPreview } from './browser.ts';
import { SAMPLES } from './samples.ts';

const SIZES = ['1920x1080', '2560x1440', '1280x720'];
/** 等账本写完。 */
const LEDGER_MS = 2700;
/** 挨打的印子一秒多就没了，别的画面早点拍。 */
const SETTLE_MS = 450;

/** 中文 Windows 自带的，没有 Office 那几套。 */
const PLAIN_FONTS = `#game { --sign: 'KaiTi'; --serif: 'SimSun'; --hand: 'KaiTi'; --figures: 'Cambria'; }`;

const { values } = parseArgs({
  options: {
    dry: { type: 'string', default: '' },
    rain: { type: 'string', default: '' },
    size: { type: 'string', multiple: true, default: SIZES },
    'plain-fonts': { type: 'boolean', default: false },
    only: { type: 'string', multiple: true, default: Object.keys(SAMPLES) },
  },
});
const out = path.join(ROOT, 'output/ui-mock');
await mkdir(out, { recursive: true });

const problems: string[] = [];
await withPreview(async (page, url) => {
  page.on('pageerror', (error) => problems.push(error.message));
  for (const size of values.size) {
    const [width, height] = size.split('x').map(Number);
    await page.setViewportSize({ width, height });
    for (const name of values.only) {
      const { state } = SAMPLES[name];
      const backdrop = state.sky.stage === 'rain' ? values.rain : values.dry;
      await page.goto(`${url}?show=${name}&backdrop=/${backdrop}`);
      if (values['plain-fonts']) await page.addStyleTag({ content: PLAIN_FONTS });
      await page.waitForFunction(() => window.costs?.length > 1);
      await untilRehearsed(page);
      await page.waitForTimeout(state.mode === 'settled' ? LEDGER_MS : SETTLE_MS);
      problems.push(...(await page.evaluate(overflowing)).map((what) => `${size} ${name}：${what} 出了画面`));
      await page.screenshot({
        path: path.join(out, `${name}_${size}${values['plain-fonts'] ? '_plain' : ''}.jpg`),
        quality: 88,
        type: 'jpeg',
      });
    }
  }
});
if (problems.length > 0) throw new Error(problems.join('\n'));
console.log(`字都在画面里，截图在 ${out}`);

/** 有字的元素有没有伸到画面外。在页面里跑。 */
function overflowing(): string[] {
  return [...document.querySelectorAll<HTMLElement>('#game *')]
    .filter((node) => node.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
    .filter((node) => [...node.childNodes].some(({ nodeType }) => nodeType === Node.TEXT_NODE))
    .filter((node) => {
      const { left, top, right, bottom } = node.getBoundingClientRect();
      return left < 0 || top < 0 || right > innerWidth || bottom > innerHeight;
    })
    .map((node) => `${node.className || node.tagName}「${node.textContent}」`);
}
