/**
 * 真显卡检查：编译全部着色器变体，渲染测试场景和正式场景的每个机位，确认画面有内容、截图能重现、没有校验错误。
 * 用到的文件一个都没变、本机已经通过的那几项直接认，不占显卡。
 *   pnpm check:gpu
 *   pnpm check:gpu --fresh   不认以前的结果，全部重跑
 */
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { Page } from 'playwright-core';
import { applyModelSet } from '../src/app/modelSet.ts';
import { ContentLibrary } from '../src/engine/content/contentLibrary.ts';
import { SCENE_CHECKS, type SceneCheck } from './check/sceneChecks.ts';
import { InputHasher, stampFiles } from './lib/checkInputs.ts';
import { readContentFiles } from './lib/content.ts';
import { openScene, serveSource, withBrowserPage } from './lib/page.ts';
import { ROOT } from './lib/paths.ts';
import { PassedChecks } from './lib/passedChecks.ts';

const { values } = parseArgs({ options: { fresh: { type: 'boolean', default: false } } });
const passed = new PassedChecks(path.join(tmpdir(), 'chiefgame-passed'));

const now = hasher();
const remaining = values.fresh ? SCENE_CHECKS : SCENE_CHECKS.filter((check) => !isPassed(check));
if (remaining.length > 0) await withBrowserPage(serveSource, runRemaining, { job: 'check' });

async function runRemaining(page: Page, url: string): Promise<void> {
  for (const scene of new Set(remaining.map((check) => check.scene))) {
    const checks = remaining.filter((check) => check.scene === scene);
    await runScene(page, url, scene, checks);
  }
}

function isPassed({ id, name }: SceneCheck): boolean {
  const pass = passed.find(id, now);
  if (!pass) return false;
  const time = new Date(pass.time).toLocaleTimeString('zh-CN');
  const source = `用到的文件都没变，认 ${path.basename(pass.where)} 在 ${time} 的结果`;
  console.log([`${name}：${source}`, ...pass.report].join('\n  '));
  return true;
}

/** 打开场景跑几项检查，通过的记下来：当时用到了什么、结果如何。 */
async function runScene(page: Page, url: string, scene: string, checks: SceneCheck[]): Promise<void> {
  const stamp = stampFiles();
  const assets = new Set<string>();
  const collect = (request: { url(): string }): void => {
    const [, asset] = new URL(request.url()).pathname.split('/assets/');
    if (asset) assets.add(decodeURIComponent(asset));
  };
  page.on('request', collect);
  await openScene(page, url, { scene, quality: 'high', seed: 1 });
  for (const { id, name, inputs = [], run } of checks) {
    const report = await run(page);
    console.log([`${name}：通过`, ...report].join('\n  '));
    if (stampFiles() !== stamp) {
      console.log('  检查期间有文件改过，这次的结果以后不认');
      continue;
    }
    const used = await page.evaluate(() => window.automation!.usedFiles());
    const hashes = hasher().hashAll(used, assets, inputs);
    passed.add(id, { inputs: hashes, report, where: ROOT, time: Date.now() });
  }
  page.off('request', collect);
}

/** 每次按现在磁盘上的内容重新算。 */
function hasher(): InputHasher {
  return new InputHasher(new ContentLibrary(applyModelSet(readContentFiles())));
}
