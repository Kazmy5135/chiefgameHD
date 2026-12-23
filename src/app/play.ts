import { DebugPanel, type Engine, type QualityTier } from '#engine';
import type { AppOptions } from './options.ts';
import { bindShortcuts } from './shortcuts.ts';
import { Hud } from './ui/hud.ts';
import { ViewInput } from './view/input.ts';
import { ViewController } from './view/viewController.ts';
import { WeatherControl } from './weatherControl.ts';

/** 切到后台再回来时，一帧最多补这么久。 */
const MAX_ELAPSED = 0.1;
/** 揭幕前先在幕布后面播这么多帧：着色器编译完，光照和雾也稳定了。 */
const WARMUP_FRAMES = 48;

/** 给人看的模式：界面、操作、逐帧播放。画面稳定、可以揭幕时完成。 */
export async function play(engine: Engine, canvas: HTMLCanvasElement, options: AppOptions): Promise<void> {
  fitCanvas(canvas);
  const weather = new WeatherControl(engine);
  const view = new ViewController(engine, new ViewInput(canvas), engine.defaultShot);
  const selectShot = (name: string): void => weather.seek(view.selectShot(name));

  selectShot(options.shot ?? engine.defaultShot);
  if (options.weatherTime !== undefined) weather.seek(options.weatherTime);

  const hud = new Hud(engine, view, weather, options.quality, {
    selectShot,
    setMode: (mode) => view[mode](),
    setQuality: (tier) => reopen({ quality: tier, shot: view.shot, weather: weather.phase }),
  });
  const shots = Object.keys(engine.shots).map(
    (name, i) => [`Digit${i + 1}`, () => selectShot(name)] as const,
  );
  bindShortcuts({
    ...Object.fromEntries(shots),
    KeyF: () => view.fly(),
    KeyG: () => view.walk(),
    KeyH: () => hud.toggle(),
    Space: () => weather.toggle(),
  });
  // 走路时点一下画面，重新锁住鼠标
  canvas.addEventListener('click', () => view.mode === 'walk' && view.resumeWalk());
  new DebugPanel(engine);
  // 给开发用的，平时不露面；按 ` 键打开
  document.querySelector<HTMLElement>('#debug')!.hidden = true;

  let previous = performance.now();
  const step = async (): Promise<void> => {
    const now = await nextFrame();
    const elapsed = Math.min((now - previous) / 1000, MAX_ELAPSED);
    previous = now;
    view.update(elapsed);
    weather.update();
    await engine.frameWhenReady(elapsed);
    hud.refresh();
  };
  for (let i = 0; i < WARMUP_FRAMES; i++) await step();
  await engine.gpu.device.queue.onSubmittedWorkDone();
  void repeat(step);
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

/** 画质在启动时就定死了，换档只能重开页面；带上机位和时刻，回来还在原处。 */
function reopen({ quality, shot, weather }: { quality: QualityTier; shot?: string; weather: number }): void {
  const params = new URLSearchParams(location.search);
  params.set('quality', quality);
  params.set('weather', weather.toFixed(1));
  if (shot === undefined) params.delete('shot');
  else params.set('shot', shot);
  location.search = params.toString();
}
