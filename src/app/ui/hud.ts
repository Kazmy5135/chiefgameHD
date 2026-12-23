import type { QualityTier, Engine } from '#engine';
import type { ViewController, ViewMode } from '../view/viewController.ts';
import type { WeatherControl } from '../weatherControl.ts';
import { ChoiceRow, element, type Choice } from './element.ts';
import { Timeline } from './timeline.ts';

/** 多久没动静就把界面淡掉，毫秒。 */
const IDLE_MS = 4000;

/** 机位的名字；场景里没写在这里的机位用它自己的代号。 */
const SHOT_LABELS: Readonly<Record<string, string>> = {
  '01_dry': '大穹顶',
  '02_rain': '黑雨',
  '03_belly': '锅炉肚子',
  '04_bridge': '旧王桥拱',
  '05_aerial': '鸟瞰',
};

const MODES: readonly Choice<Exclude<ViewMode, 'shot'>>[] = [
  { value: 'fly', label: '自由飞', hint: '自由飞（F）' },
  { value: 'walk', label: '下地走', hint: '第一人称走栈道（G）' },
];

const QUALITIES: readonly Choice<QualityTier>[] = [
  { value: 'low', label: '低', hint: '画质低：核显也能看' },
  { value: 'medium', label: '中', hint: '画质中' },
  { value: 'high', label: '高', hint: '画质高：RTX 3060 Ti 以上' },
];

const HINTS: Readonly<Record<ViewMode, string>> = {
  shot: '拖动画面或按 W A S D 离开机位',
  fly: 'W A S D 飞　Q E 升降　Shift 加速　拖动转向',
  walk: 'W A S D 走　Shift 跑　点画面锁定鼠标，Esc 放开',
};

export interface HudActions {
  selectShot(name: string): void;
  setMode(mode: Exclude<ViewMode, 'shot'>): void;
  setQuality(tier: QualityTier): void;
}

/** 画面下沿的一条控制栏。不动几秒自己淡掉，H 键整个藏起来截图。 */
export class Hud {
  private readonly root = element('div', { id: 'hud' });
  private readonly shots: ChoiceRow<string>;
  private readonly modes: ChoiceRow<Exclude<ViewMode, 'shot'>>;
  private readonly timeline: Timeline;
  private readonly hint = element('p', { className: 'hint' });
  private readonly view: ViewController;
  private idleTimer = 0;

  constructor(
    engine: Engine,
    view: ViewController,
    weather: WeatherControl,
    tier: QualityTier,
    actions: HudActions,
  ) {
    this.view = view;
    const shots = Object.keys(engine.shots).map((value, i) => {
      const label = SHOT_LABELS[value] ?? value;
      return { value, label, hint: `${label}（${i + 1}）` };
    });
    this.shots = new ChoiceRow('机位', shots, actions.selectShot);
    this.modes = new ChoiceRow('怎么看', MODES, actions.setMode);
    const quality = new ChoiceRow('画质', QUALITIES, actions.setQuality);
    quality.selected = tier;
    this.timeline = new Timeline(engine.weather, weather);

    const left = element('div', { className: 'group' }, [this.shots.root, this.modes.root]);
    const right = element('div', { className: 'group' }, [
      element('span', { className: 'label', textContent: '画质' }),
      quality.root,
      this.hideButton(),
    ]);
    this.root.append(this.hint, this.timeline.root, element('div', { className: 'bar' }, [left, right]));
    document.body.append(this.root);
    for (const type of ['pointermove', 'pointerdown', 'keydown'])
      window.addEventListener(type, () => this.wake());
    this.wake();
  }

  toggle(): void {
    this.root.hidden = !this.root.hidden;
  }

  refresh(): void {
    if (this.root.hidden) return;
    const { mode, shot } = this.view;
    this.shots.selected = shot;
    this.modes.selected = mode === 'shot' ? undefined : mode;
    this.hint.textContent = HINTS[mode];
    this.timeline.refresh();
  }

  private hideButton(): HTMLButtonElement {
    const button = element('button', { type: 'button', textContent: '藏起界面 H', title: '再按 H 回来' });
    button.addEventListener('click', () => {
      button.blur();
      this.toggle();
    });
    return button;
  }

  private wake(): void {
    this.root.classList.remove('idle');
    window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => this.root.classList.add('idle'), IDLE_MS);
  }
}
