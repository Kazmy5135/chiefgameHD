import { element } from '../element.ts';
import type { UiText } from './text.ts';

/** 摆这么多帧。幕布后面播的帧数比它多，揭幕前一定撤掉了。 */
const FRAMES = 30;
/** 平时靠这些类名才露出来的，全露出来。 */
const POSES: readonly (readonly [selector: string, ...classes: string[]])[] = [
  ['.tip, .line, .hurt .mark', 'shown'],
  ['.scald', 'on'],
  ['.gauge', 'warning'],
  ['.crosshair', 'reach', 'charging'],
  ['.prompt', 'held'],
];

/**
 * 幕布还盖着时，把玩的时候会冒出来的东西几乎透明地真画一遍。浏览器第一次画一种样子要现编
 * 合成用的画图管线，留到打起来再编，第一条提示弹出时会顿一百多毫秒。
 */
export class Rehearsal {
  private readonly root: HTMLElement;
  private frames = 0;

  /** screens 照着抄一份来摆，原件不动。 */
  constructor(host: HTMLElement, screens: readonly HTMLElement[], tips: UiText['tips']) {
    this.root = element('div', { className: 'rehearsal', inert: true });
    this.root.append(...screens.map((screen) => screen.cloneNode(true)));
    for (const node of this.root.querySelectorAll<HTMLElement>('[hidden]')) node.hidden = false;
    this.root
      .querySelector('.tip')!
      .append(
        ...Object.values(tips).flatMap(({ title, text }) => [
          element('b', { textContent: title }),
          element('p', { textContent: text }),
        ]),
      );
    // 压力表的渐变按编号找，找到的是最前面那份；原件还藏着，找到它就画不出颜色
    host.prepend(this.root);
  }

  /** 每帧一次；摆够了自己撤。第二帧才摆姿势，滑进来的过程也要画到。 */
  step(): void {
    this.frames++;
    if (this.frames === 2)
      for (const [selector, ...classes] of POSES)
        for (const node of this.root.querySelectorAll(selector)) node.classList.add(...classes);
    if (this.frames === FRAMES) this.root.remove();
  }
}
