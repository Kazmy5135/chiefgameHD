import { type ContentLibrary, DebugPanel, type Engine, FrameBudget } from '#engine';
import { hasGallery, openGallery } from './gallery.ts';
import type { AppOptions } from './options.ts';
import { bindShortcuts } from './shortcuts.ts';
import { openTour } from './tour.ts';
import { ViewInput } from './view/input.ts';

/** 切到后台再回来时，一帧最多补这么久。 */
const MAX_ELAPSED = 0.1;
/** 揭幕前先在幕布后面播这么多帧：着色器编译完，光照和雾也稳定了。 */
const WARMUP_FRAMES = 48;

/** 给人看的模式：界面、操作、逐帧播放。画面稳定、可以揭幕时完成；之后哪一帧出错就停下，交给 onFailure。 */
export async function play(
  engine: Engine,
  content: ContentLibrary,
  canvas: HTMLCanvasElement,
  options: AppOptions,
  onFailure: (error: unknown) => void,
): Promise<void> {
  fitCanvas(canvas);
  const input = new ViewInput(canvas);
  const session = hasGallery(engine)
    ? openGallery(engine, content, input, options)
    : openTour(engine, canvas, input, options);
  bindShortcuts(session.shortcuts);
  new DebugPanel(engine);
  // 给开发用的，平时不露面；按 ` 键打开
  document.querySelector<HTMLElement>('#debug')!.hidden = true;

  const budget = new FrameBudget();
  let previous = performance.now();
  const step = async (): Promise<void> => {
    const now = await nextFrame();
    const elapsed = Math.min((now - previous) / 1000, MAX_ELAPSED);
    previous = now;
    session.update(elapsed);
    await engine.frameWhenReady(elapsed);
    session.refresh();
  };
  for (let i = 0; i < WARMUP_FRAMES; i++) await step();
  await engine.gpu.device.queue.onSubmittedWorkDone();
  const { renderer } = engine;
  const stepWithinBudget = async (): Promise<void> => {
    const before = previous;
    await step();
    budget.observe(previous - before, renderer.timer.frameMilliseconds || undefined);
    renderer.thrift = budget.thrift;
  };
  repeat(stepWithinBudget).catch(onFailure);
}

async function repeat(step: () => Promise<void>): Promise<never> {
  for (;;) await step();
}

function nextFrame(): Promise<number> {
  return new Promise(requestAnimationFrame);
}

function fitCanvas(canvas: HTMLCanvasElement): void {
  const resize = (): void => {
    canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
    canvas.height = Math.round(canvas.clientHeight * devicePixelRatio);
  };
  resize();
  window.addEventListener('resize', resize);
}
