type Child = Node | string;

/** 造一个元素：属性直接赋，`data-` 和 `aria-` 走 attributes。 */
export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<HTMLElementTagNameMap[K]> = {},
  children: readonly Child[] = [],
  attributes: Readonly<Record<string, string>> = {},
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), properties);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

export interface Choice<T extends string> {
  readonly value: T;
  readonly label: string;
  /** 悬停时的说明，含快捷键。 */
  readonly hint: string;
}

/** 一排只能选一个的文字按钮。 */
export class ChoiceRow<T extends string> {
  readonly root: HTMLElement;
  private readonly buttons: ReadonlyMap<T, HTMLButtonElement>;

  constructor(label: string, choices: readonly Choice<T>[], onSelect: (value: T) => void) {
    this.buttons = new Map(
      choices.map((choice) => {
        const button = element('button', { type: 'button', textContent: choice.label, title: choice.hint });
        button.addEventListener('click', () => {
          // 焦点留在按钮上的话，空格会再按它一次
          button.blur();
          onSelect(choice.value);
        });
        return [choice.value, button];
      }),
    );
    this.root = element('div', { className: 'choices' }, [...this.buttons.values()], {
      role: 'group',
      'aria-label': label,
    });
  }

  /** 标出当前选中的；undefined 就都不亮。 */
  set selected(selected: T | undefined) {
    for (const [value, button] of this.buttons)
      button.setAttribute('aria-pressed', String(value === selected));
  }
}
