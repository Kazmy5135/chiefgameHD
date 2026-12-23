import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { applyModelSet } from '../../src/app/modelSet.ts';
import { ContentLibrary, Engine, type Gpu, type Plugin, type QualityTier } from '../../src/engine/index.ts';
import { PLUGINS } from '../../src/plugins/index.ts';
import { readContentFiles } from '../lib/content.ts';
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
}

export interface SoftwareEngine {
  readonly engine: Engine;
  /** 最近渲染的一帧，PNG。 */
  readImage(): Promise<Buffer>;
}

/** 在 Node 里用软件适配器跑整个引擎，插件、场景、着色器都和网页里一样。 */
export async function createSoftwareEngine(options: SoftwareOptions): Promise<SoftwareEngine> {
  const { tier, seed, models, width, height, plugins = [] } = options;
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
  await engine.install([...PLUGINS, ...plugins]);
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

/** 引擎用 fetch 取模型和贴图，这里改成读 public/。 */
function serveAssets(): void {
  globalThis.fetch = async (url) => new Response(await readFile(path.join(ROOT, 'public', String(url))));
}
