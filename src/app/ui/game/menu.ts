import { element } from '../element.ts';

/** 上一项、下一项。左右留给滑块。 */
const STEPS: Readonly<Record<string, number>> = { ArrowUp: -1, KeyW: -1, ArrowDown: 1, KeyS: 1 };

export interface Screen {
  readonly root: HTMLElement;
  /** 键盘一开始停在哪。 */
  readonly first: HTMLElement;
}

export function plate(label: string, onClick: () => void): HTMLButtonElement {
  const button = element('button', { type: 'button', className: 'plate', textContent: label });
  button.addEventListener('click', onClick);
  return button;
}

/** 一屏菜单：上下键、W S 挪，回车按下；鼠标指着哪个，键盘就从哪个接着走。 */
export function openMenu({ root, first }: Screen): void {
  root.hidden = false;
  first.focus({ preventScroll: true });
}

/** 接上键盘。只在屏幕露着的时候管用。 */
export function bindMenuKeys({ root, first }: Screen): void {
  root.addEventListener('pointerover', ({ target }) => {
    const stop = target instanceof HTMLElement ? target.closest<HTMLElement>('button, input') : null;
    stop?.focus({ preventScroll: true });
  });
  window.addEventListener('keydown', (event) => {
    const step = STEPS[event.code];
    if (root.hidden || step === undefined) return;
    event.preventDefault();
    const stops = [...root.querySelectorAll<HTMLElement>('button, input')].filter(
      (stop) => stop.offsetParent !== null,
    );
    const index = stops.indexOf(document.activeElement as HTMLElement);
    const next = index < 0 ? first : stops[(index + step + stops.length) % stops.length];
    next.focus({ preventScroll: true });
  });
}
