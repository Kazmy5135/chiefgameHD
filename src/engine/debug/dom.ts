/** 调试面板用的几个小控件。 */
export function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

export function createSelect(
  label: string,
  options: readonly string[],
  onChange: (value: string) => void,
): { row: HTMLElement; select: HTMLSelectElement } {
  const select = createElement('select', {}, ...options.map((name) => new Option(name)));
  select.addEventListener('change', () => onChange(select.value));
  return { row: createElement('label', {}, label, select), select };
}

export interface SliderRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
}

export function createSlider(
  label: string,
  { min, max, step, value }: SliderRange,
  onInput: (value: number) => void,
): { row: HTMLElement; input: HTMLInputElement } {
  const input = createElement('input', { type: 'range' });
  Object.assign(input, { min, max, step });
  input.value = String(value);
  input.addEventListener('input', () => onInput(input.valueAsNumber));
  return { row: createElement('label', {}, label, input), input };
}
