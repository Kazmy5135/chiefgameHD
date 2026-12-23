import type { Engine, QualityTier } from '#engine';
import type { ViewController, ViewMode } from '../view/viewController.ts';
import type { WeatherControl } from '../weatherControl.ts';
import { ControlBar, textButton } from './controlBar.ts';
import { ChoiceRow, type Choice } from './element.ts';
import { Timeline } from './timeline.ts';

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

const HINTS: Readonly<Record<ViewMode, string>> = {
  shot: '拖动画面或按 W A S D 离开机位',
  fly: 'W A S D 飞　Q E 升降　Shift 加速　拖动转向',
  walk: 'W A S D 走　Shift 跑　点画面锁定鼠标，Esc 放开',
};

export interface HudActions {
  selectShot(name: string): void;
  setMode(mode: Exclude<ViewMode, 'shot'>): void;
  setQuality(tier: QualityTier): void;
  openGallery(): void;
}

/** 正式场景的控制栏：天气、机位、怎么看。 */
export class Hud {
  private readonly bar: ControlBar;
  private readonly shots: ChoiceRow<string>;
  private readonly modes: ChoiceRow<Exclude<ViewMode, 'shot'>>;
  private readonly timeline: Timeline;
  private readonly view: ViewController;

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
    this.timeline = new Timeline(engine.weather, weather);
    this.bar = new ControlBar(tier, actions.setQuality);
    const gallery = textButton('看怪物', '挑一只怪，看它的动作', actions.openGallery);
    this.bar.mount([this.timeline.root], [this.shots.root, this.modes.root, gallery]);
  }

  toggle(): void {
    this.bar.toggle();
  }

  refresh(): void {
    if (this.bar.isHidden) return;
    const { mode, shot } = this.view;
    this.shots.selected = shot;
    this.modes.selected = mode === 'shot' ? undefined : mode;
    this.bar.hint.textContent = HINTS[mode];
    this.timeline.refresh();
  }
}
