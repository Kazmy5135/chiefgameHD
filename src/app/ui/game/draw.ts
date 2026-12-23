const SVG = 'http://www.w3.org/2000/svg';

/** 造一个 SVG 元素。 */
export function svg(
  tag: string,
  attributes: Readonly<Record<string, string | number>> = {},
  children: readonly (Node | string)[] = [],
): SVGElement {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  node.append(...children);
  return node;
}

/** 值变了才写。每帧都可以调，不变就不碰 DOM。 */
export function whenChanged<T>(write: (value: T) => void): (value: T) => void {
  let last: T | undefined;
  return (value) => {
    if (value === last) return;
    last = value;
    write(value);
  };
}

export const setText = (node: Element): ((text: string) => void) =>
  whenChanged((text) => (node.textContent = text));

export const setHidden = (node: HTMLElement): ((isHidden: boolean) => void) =>
  whenChanged((isHidden) => (node.hidden = isHidden));

export const setClass = (node: Element, name: string): ((isOn: boolean) => void) =>
  whenChanged((isOn) => node.classList.toggle(name, isOn));

/** 0 到 1 的比例，写成 CSS 变量，按 1/steps 取整，免得每帧都在重画。 */
export function setShare(node: HTMLElement | SVGElement, name: string, steps = 200): (share: number) => void {
  const write = whenChanged((step: number) => node.style.setProperty(name, String(step / steps)));
  return (share) => write(Math.round(Math.min(Math.max(share, 0), 1) * steps));
}

/** 重新播一遍元素上的 CSS 动画。 */
export function replay(node: HTMLElement | SVGElement, className: string): void {
  node.classList.remove(className);
  // 读一次布局，浏览器才认为类名真的去掉过
  void node.getBoundingClientRect();
  node.classList.add(className);
}
