import { createGpu, DebugPanel, Engine, FreeCamera } from '#engine';
import { PLUGINS } from '../plugins/index.ts';
import { createAutomation } from './automation.ts';
import { content, enableShaderReload, shaderSources } from './bundle.ts';
import { readOptions, type AppOptions } from './options.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const message = document.querySelector<HTMLParagraphElement>('#message')!;

async function start(options: AppOptions): Promise<void> {
  const gpu = await createGpu();
  const assetUrl = `${import.meta.env.BASE_URL}assets/`;
  const { quality: tier, seed } = options;
  const engine = new Engine({ gpu, canvas, content, shaderSources, assetUrl, tier, seed });
  await engine.install(PLUGINS);
  const scene = `scenes/${options.scene}`;
  await engine.loadScene(scene);
  enableShaderReload(engine);
  message.hidden = true;
  if (options.isAutomated) window.automation = createAutomation(engine, canvas, scene);
  else play(engine);
}

function play(engine: Engine): void {
  new DebugPanel(engine);
  const camera = new FreeCamera(engine, canvas);
  const resize = (): void => {
    canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
    canvas.height = Math.round(canvas.clientHeight * devicePixelRatio);
  };
  resize();
  window.addEventListener('resize', resize);
  let previous = performance.now();
  const tick = (now: number): void => {
    const elapsed = Math.min((now - previous) / 1000, 0.1);
    previous = now;
    camera.update(elapsed);
    engine.frame(elapsed);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

start(readOptions(location.search)).catch((error: unknown) => {
  const reason = error instanceof Error ? error.message : String(error);
  window.startupError = reason;
  message.hidden = false;
  message.textContent = reason;
  console.error(error);
});
