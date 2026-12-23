import type { QualityTier } from '#engine';
import { ChoiceRow, element, type Choice } from './element.ts';

/** 多久没动静就把界面淡掉，毫秒。 */
const IDLE_MS = 4000;

const QUALITIES: readonly Choice<QualityTier>[] = [
  { value: 'low', label: '低', hint: '画质低：核显也能看' },
  { value: 'medium', label: '中', hint: '画质中' },
  { value: 'high', label: '高', hint: '画质高：RTX 3060 Ti 以上' },
];

/** 一个文字按钮，焦点不留在上面，否则空格会再按它一次。 */
export function textButton(label: string, hint: string, onClick: () => void): HTMLButtonElement {
  const button = element('button', { type: 'button', textContent: label, title: hint });
  button.addEventListener('click', () => {
    button.blur();
    onClick();
  });
  return button;
}

/** 画面下沿的控制栏外壳。不动几秒自己淡掉，H 键整个藏起来截图；里面放什么由场景决定。 */
export class ControlBar {
  readonly hint = element('p', { className: 'hint' });
  private readonly root = element('div', { id: 'hud' });
  private readonly quality: ChoiceRow<QualityTier>;
  private idleTimer = 0;

  constructor(tier: QualityTier, setQuality: (tier: QualityTier) => void) {
    this.quality = new ChoiceRow('画质', QUALITIES, setQuality);
    this.quality.selected = tier;
    for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel'])
      window.addEventListener(type, () => this.wake(), { passive: true });
  }

  /** rows 从上到下各占一行，left 和画质一起放在最下面一行。 */
  mount(rows: readonly HTMLElement[], left: readonly HTMLElement[]): void {
    const right = element('div', { className: 'group' }, [
      element('span', { className: 'label', textContent: '画质' }),
      this.quality.root,
      textButton('藏起界面 H', '再按 H 回来', () => this.toggle()),
    ]);
    const bar = element('div', { className: 'bar' }, [element('div', { className: 'group' }, left), right]);
    this.root.append(this.hint, ...rows, bar);
    document.body.append(this.root);
    this.wake();
  }

  get isHidden(): boolean {
    return this.root.hidden === true;
  }

  toggle(): void {
    this.root.hidden = !this.root.hidden;
  }

  private wake(): void {
    this.root.classList.remove('idle');
    window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => this.root.classList.add('idle'), IDLE_MS);
  }
}
