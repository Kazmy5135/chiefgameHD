/**
 * 打一个能玩的成品放进指定文件夹，双击里面的 start.cmd 就玩。例：
 *   pnpm package:demo ../demo
 * 先放到旁边的新文件夹，用里面自带的启动脚本和真显卡打开，让自动试玩从标题打到结账、输了再来一趟，没出错、画面一直正常才整个换过去；
 * 上一版留在「…-上一版」。
 * 打不开就报错，原来的文件夹一点不动。
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
// 删和拷贝都用异步版：Windows 上同步版遇到中文文件夹名，删不掉也不报错，拷贝会写成乱码
import { cp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { withBrowserPage, type SiteServer } from './lib/page.ts';
import { ROOT } from './lib/paths.ts';
import { loseThenRetry } from './play/secondTrip.ts';
import { lookAt, playWholeGame } from './play/wholeGame.ts';

/** 到标题最多等这么久，超过算打不开。 */
const OPEN_TIMEOUT_MS = 60_000;
const IMAGES = path.join(ROOT, 'output/package');
/** 我们自己写的日志都以「[模块名]」开头，浏览器自己的警告不进报告。 */
const OWN_LOG = /^\[[\w-]+\]/;
/** 报告里最多列几条警告。 */
const MOST_WARNINGS = 20;

const target = path.resolve(process.argv[2] ?? '');
if (process.argv.length < 3) throw new Error('要写放到哪个文件夹');
const [next, previous] = [`${target}-新版`, `${target}-上一版`];

const version = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
execFileSync('pnpm', ['build'], { cwd: ROOT, stdio: 'inherit', shell: true });
await rm(next, { recursive: true, force: true });
await cp(path.join(ROOT, 'dist'), next, { recursive: true });
// 不放在 public 里：Vite 用同步版清空 dist，遇到中文文件名会直接崩掉
await cp(path.join(ROOT, 'tools/package/怎么玩.txt'), path.join(next, '怎么玩.txt'));
await writeFile(path.join(next, '版本.txt'), `${version}\n`);

const report = await withBrowserPage(() => servePackage(next), tryOut, { job: 'check', isFirstVisit: true });
console.log(report);
await swap();
console.log(`${version} 已放进 ${target}`);

/** 和人双击 start.cmd 一样起服务，只是不替他开浏览器。 */
async function servePackage(directory: string): Promise<SiteServer> {
  const server = spawn('cmd', ['/c', path.join(directory, 'start.cmd')], {
    env: { ...process.env, CHIEFGAME_NO_BROWSER: '1' },
    windowsHide: true,
  });
  const url = await addressFrom(server);
  // start.cmd 里面又起了一个 PowerShell，要连它一起停
  const close = async (): Promise<void> =>
    void execFileSync('taskkill', ['/pid', `${server.pid}`, '/t', '/f']);
  return { url, close };
}

function addressFrom(server: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let printed = '';
    const listen = (chunk: Buffer): void => {
      printed += chunk.toString();
      const url = /http:\/\/localhost:\d+\//.exec(printed)?.[0];
      if (url) resolve(url);
    };
    server.stdout?.on('data', listen);
    server.stderr?.on('data', listen);
    server.once('exit', () => reject(new Error(`start.cmd 没起来：${printed}`)));
  });
}

/** 从新浏览器打开到标题，再让自动试玩推门进去打到结账，输一趟，再来一趟：不报错，画面不黑不白。 */
async function tryOut(page: Page, url: string): Promise<string> {
  const problems: string[] = [];
  const warnings: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
    if (message.type() === 'warning' && OWN_LOG.test(message.text())) warnings.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  await page.setViewportSize({ width: 1920, height: 1080 });
  const seconds = await openTitle(page, url);
  await page.waitForSelector('#loading', { state: 'hidden' });
  problems.push(...(await lookAt(page, IMAGES, 'title')));
  // 只在页面里按键，不碰人的鼠标键盘
  await openTitle(page, `${url}?pilot`);
  await page.click('button:has-text("推门进去")');
  const game = await playWholeGame(page, IMAGES);
  problems.push(...game.problems);
  if (problems.length === 0) problems.push(...(await loseThenRetry(page, IMAGES)));
  const report = [
    `打开到标题 ${seconds.toFixed(1)} 秒`,
    ...game.report,
    `  警告 ${warnings.length} 条`,
    ...warnings.slice(0, MOST_WARNINGS),
    `截图在 ${IMAGES}`,
  ].join('\n');
  if (problems.length > 0) throw new Error(`新版有毛病，没有换：\n${problems.join('\n')}\n${report}`);
  return report;
}

/** 返回用了几秒。 */
async function openTitle(page: Page, url: string): Promise<number> {
  const started = performance.now();
  await page.goto(url);
  await page.waitForSelector('#loading.done, #loading.failed', {
    state: 'attached',
    timeout: OPEN_TIMEOUT_MS,
  });
  return (performance.now() - started) / 1000;
}

/** 换不成（有人正开着旧版）就把旧版放回去。 */
async function swap(): Promise<void> {
  await rm(previous, { recursive: true, force: true });
  if (existsSync(target)) await rename(target, previous);
  try {
    await rename(next, target);
  } catch (error) {
    if (existsSync(previous)) await rename(previous, target);
    throw error;
  }
}
