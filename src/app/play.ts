import { type ContentLibrary, DebugPanel, type Engine } from '#engine';
import { hasGallery, openGallery } from './gallery.ts';
import type { AppOptions } from './options.ts';
import { bindShortcuts } from './shortcuts.ts';
import { openTour } from './tour.ts';
import { ViewInput } from './view/input.ts';

/** 切到后台再回来时，一帧最多补这么久。 */
const MAX_ELAPSED = 0.1;
/** 揭幕前先在幕布后面播这么多帧：着色器编译完，光照和雾也稳定了。 */
const WARMUP_FRAMES = 48;

/** 给人看的模式：界面、操作、逐帧播放。画面稳定、可以揭幕时完成。 */
export async function play(
  engine: Engine,
  content: ContentLibrary,
  canvas: HTMLCanvasElement,
  options: AppOptions,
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

  let previous = performance.now();
  const step = (now: number): void => {
    const elapsed = Math.min((now - previous) / 1000, MAX_ELAPSED);
    previous = now;
    session.update(elapsed);
    engine.frame(elapsed);
    session.refresh();
  };
  for (let i = 0; i < WARMUP_FRAMES; i++) step(await nextFrame());
  await engine.gpu.device.queue.onSubmittedWorkDone();
  const loop = (now: number): void => {
    step(now);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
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
