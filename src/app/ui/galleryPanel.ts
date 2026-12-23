import type { QualityTier, Weather } from '#engine';
import type { ExhibitedCreature } from '../../plugins/creatures/index.ts';
import type { WeatherControl } from '../weatherControl.ts';
import { ControlBar, textButton } from './controlBar.ts';
import { ChoiceRow, element } from './element.ts';
import { Timeline } from './timeline.ts';

export interface GalleryActions {
  selectCreature(id: string): void;
  /** 再点同一个动作会从头演。 */
  selectItem(label: string): void;
  setQuality(tier: QualityTier): void;
  /** 回到来时的场景。 */
  readonly home: { readonly title: string; leave(): void };
}

/** 展台的控制栏：挑怪、挑动作。 */
export class GalleryPanel {
  private readonly bar: ControlBar;
  private readonly timeline: Timeline;
  private readonly creatures: ChoiceRow<string>;
  private readonly items = element('div', { className: 'items' });
  private readonly actions: GalleryActions;
  private itemRow: ChoiceRow<string> | undefined;

  constructor(
    creatures: readonly ExhibitedCreature[],
    weather: Weather,
    control: WeatherControl,
    tier: QualityTier,
    actions: GalleryActions,
  ) {
    this.actions = actions;
    this.timeline = new Timeline(weather, control);
    const choices = creatures.map(({ id, name }, i) => ({
      value: id,
      label: name,
      hint: `${name}（${i + 1}）`,
    }));
    this.creatures = new ChoiceRow('怪物', choices, actions.selectCreature);
    this.bar = new ControlBar(tier, actions.setQuality);
    this.bar.hint.textContent = '拖动画面绕着看　滚轮拉近拉远　再点同一个动作从头演';
    const { title, leave } = actions.home;
    const back = textButton(`回${title}`, '回到来时的场景', leave);
    this.bar.mount([this.items, this.timeline.root], [this.creatures.root, back]);
  }

  /** 换了一只怪：动作清单跟着换。 */
  show({ id, items }: ExhibitedCreature): void {
    this.creatures.selected = id;
    const choices = items.map(({ label }) => ({ value: label, label, hint: label }));
    this.itemRow = new ChoiceRow('动作', choices, this.actions.selectItem);
    this.items.replaceChildren(this.itemRow.root);
  }

  set selectedItem(label: string) {
    if (this.itemRow) this.itemRow.selected = label;
  }

  toggle(): void {
    this.bar.toggle();
  }

  refresh(): void {
    if (!this.bar.isHidden) this.timeline.refresh();
  }
}
