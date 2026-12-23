import type { Engine } from '#engine';
import type { AppOptions } from './options.ts';
import { reopen, type Session } from './session.ts';
import { Hud } from './ui/hud.ts';
import type { ViewInput } from './view/input.ts';
import { ViewController } from './view/viewController.ts';
import { WeatherControl } from './weatherControl.ts';

/** 展台在哪个场景。 */
const GALLERY_SCENE = 'creature_stage';

/** 逛场景：固定机位、自由飞、下地走。 */
export function openTour(
  engine: Engine,
  canvas: HTMLCanvasElement,
  input: ViewInput,
  options: AppOptions,
): Session {
  const weather = new WeatherControl(engine);
  const view = new ViewController(engine, input, engine.defaultShot);
  const selectShot = (name: string): void => weather.seek(view.selectShot(name));

  selectShot(options.shot ?? engine.defaultShot);
  if (options.weatherTime !== undefined) weather.seek(options.weatherTime);

  const hud = new Hud(engine, view, weather, options.quality, {
    selectShot,
    setMode: (mode) => view[mode](),
    // 带上机位和时刻，回来还在原处
    setQuality: (quality) => reopen({ quality, shot: view.shot, weather: weather.phase.toFixed(1) }),
    openGallery: () =>
      reopen({ scene: GALLERY_SCENE, from: options.scene, shot: undefined, weather: undefined }),
  });
  // 走路时点一下画面，重新锁住鼠标
  canvas.addEventListener('click', () => view.mode === 'walk' && view.resumeWalk());
  const shots = Object.keys(engine.shots).map(
    (name, i) => [`Digit${i + 1}`, () => selectShot(name)] as const,
  );
  return {
    shortcuts: {
      ...Object.fromEntries(shots),
      KeyF: () => view.fly(),
      KeyG: () => view.walk(),
      KeyH: () => hud.toggle(),
      Space: () => weather.toggle(),
    },
    update(elapsed) {
      view.update(elapsed);
      weather.update();
    },
    refresh: () => hud.refresh(),
  };
}
