import { createGpu, Engine, type Gpu, Model, ModelInstance } from '#engine';
import { playerSettings } from '#game';
import { PLUGINS } from '../plugins/index.ts';
import { createAutomation } from './automation.ts';
import { enableShaderReload, openContent, shaderSources, START_LEVEL, START_SCENE } from './bundle.ts';
import { GameHost } from './game.ts';
import { readOptions, type AppOptions } from './options.ts';
import { play } from './play.ts';
import { titleOf } from './sceneTitle.ts';
import { TEXTS } from './ui/game/texts.ts';
import { LoadingScreen } from './ui/loadingScreen.ts';

const PROGRESS_MS = 100;
/** 进度条里模型占多少，剩下的留给编译着色器和画出第一帧。 */
const MODELS_SHARE = 0.8;

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const loading = new LoadingScreen();

async function start(options: AppOptions): Promise<void> {
  const content = openContent(options.models);
  document.title = loading.title = titleOf(content, options.scene);
  loading.show('正在唤醒显卡', 0);
  const gpu = await openGpu();
  void gpu.lost.then(fail);
  const assetUrl = `${import.meta.env.BASE_URL}assets/`;
  const { quality: tier, seed } = options;
  const engine = new Engine({ gpu, canvas, content, shaderSources, assetUrl, tier, seed });
  const game = options.isAutomated || options.isViewing ? undefined : new GameHost(START_LEVEL, options);
  await engine.install(game ? [...PLUGINS, ...game.plugins] : PLUGINS);
  const scene = `scenes/${options.scene}`;
  await reportModels(engine, engine.loadScene(scene));
  enableShaderReload(engine);
  if (options.isAutomated) {
    window.automation = createAutomation(engine, content, canvas, scene);
  } else {
    loading.show('正在点灯', MODELS_SHARE);
    await play(engine, content, canvas, options, game, fail);
  }
  loading.finish();
  if (game) void engine.renderer.prepareSeeThrough();
}

/** 打不开时告诉人该怎么办，原因附在后面。 */
async function openGpu(): Promise<Gpu> {
  const { browser, gpu } = TEXTS.loading;
  if (!('gpu' in navigator)) throw new Error(browser);
  try {
    return await createGpu();
  } catch (error) {
    throw new Error(`${gpu}（${error instanceof Error ? error.message : String(error)}）`, { cause: error });
  }
}

/** 场景加载期间，按就绪的模型数更新进度。 */
async function reportModels(engine: Engine, isLoaded: Promise<void>): Promise<void> {
  const report = (): void => {
    const total = [...engine.world.query(Model)].length;
    const ready = [...engine.world.query(ModelInstance)].length;
    if (total > 0) loading.show(`正在搭棚子 ${ready} / ${total}`, (ready / total) * MODELS_SHARE);
  };
  const timer = window.setInterval(report, PROGRESS_MS);
  try {
    await isLoaded;
  } finally {
    window.clearInterval(timer);
  }
}

/** 载入时、玩的时候出错都到这里：盖住画面，说清原因。 */
function fail(error: unknown): void {
  const reason = error instanceof Error ? error.message : String(error);
  window.startupError ??= reason;
  loading.fail(reason);
  console.error(error);
}

start(readOptions(location.search, START_SCENE, playerSettings().quality)).catch(fail);
