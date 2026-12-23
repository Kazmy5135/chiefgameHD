import os from 'node:os';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { applyModelSet } from '../../src/app/modelSet.ts';
import { ContentLibrary, Engine, type Gpu, type Plugin, type QualityTier } from '../../src/engine/index.ts';
import { PLUGINS } from '../../src/plugins/index.ts';
import { readContentFiles } from '../lib/content.ts';
import { MachineLock } from '../lib/machineLock.ts';
import { ROOT } from '../lib/paths.ts';
import { readShaders } from '../lib/shaders.ts';
import { createSoftwareGpu } from './gpu.ts';
import { encodePng } from './readback.ts';

export interface SoftwareOptions {
  readonly tier: QualityTier;
  readonly seed: number;
  /** 用哪一套模型；省略时用配置里写的。 */
  readonly models?: string;
  readonly width: number;
  readonly height: number;
  /** 除了场景的插件还装什么，比如玩法。 */
  readonly plugins?: readonly Plugin[];
  /** 只编译、不渲染：几秒就完，不占多少内存，不用排队。 */
  readonly isCompileOnly?: boolean;
}

/**
 * 一个渲染要占几个核、4–10 GB 内存，几个会话一起开会把整台机器的内存用光，连显卡检查也跟着崩。
 */
const RENDER_SLOTS = new MachineLock({
  id: 'chiefgame-software',
  label: '软件渲染',
  stuckAfterMs: 30 * 60 * 1000,
  slots: 2,
});

export interface SoftwareEngine {
  readonly engine: Engine;
  /** 最近渲染的一帧，PNG。 */
  readImage(): Promise<Buffer>;
}

/** 在 Node 里用软件适配器跑整个引擎，插件、场景、着色器都和网页里一样。 */
export async function createSoftwareEngine(options: SoftwareOptions): Promise<SoftwareEngine> {
  const { tier, seed, models, width, height, plugins = [], isCompileOnly = false } = options;
  if (!isCompileOnly) await takeTurn();
  const gpu = await createSoftwareGpu();
  const target = createTarget(gpu, width, height);
  serveAssets();
  const engine = new Engine({
    gpu,
    canvas: createCanvas(target),
    content: new ContentLibrary(applyModelSet(readContentFiles(), models)),
    shaderSources: readShaders(),
    assetUrl: '/assets/',
    tier,
    seed,
  });
  // Node 里没有声卡接口，画图也用不着声音
  await engine.install([...PLUGINS.filter(({ name }) => name !== 'audio'), ...plugins]);
  return { engine, readImage: () => encodePng(gpu.device, target) };
}

function createTarget({ device, canvasFormat }: Gpu, width: number, height: number): GPUTexture {
  const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC;
  return device.createTexture({ label: 'canvas', size: [width, height], format: canvasFormat, usage });
}

/** 引擎只用到画布的宽高和当前贴图。 */
function createCanvas(target: GPUTexture): HTMLCanvasElement {
  const context = { configure: () => undefined, getCurrentTexture: () => target };
  const canvas = { width: target.width, height: target.height, getContext: () => context };
  return canvas as unknown as HTMLCanvasElement;
}

/** 检查里的小图排最前；别的渲染慢慢来，处理器先给检查、试玩和人在用的程序。 */
async function takeTurn(): Promise<void> {
  const isCheck = process.env.CHIEFGAME_CHECK === '1';
  await RENDER_SLOTS.hold(isCheck ? 0 : Date.now());
  if (!isCheck) os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
}

/** 引擎用 fetch 取模型和贴图，这里改成读 public/。 */
function serveAssets(): void {
  globalThis.fetch = async (url) => new Response(await readFile(path.join(ROOT, 'public', String(url))));
}
