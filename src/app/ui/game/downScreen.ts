import { element } from '../element.ts';
import type { UiText } from './text.ts';

/** 倒地到爬起来之间盖一层。不用按什么，到点玩法自己把人送回屋檐。 */
export class DownScreen {
  readonly root: HTMLElement;
  private readonly dropped: HTMLElement;

  constructor(text: UiText['down']) {
    this.dropped = element('p', { textContent: text.dropped });
    this.root = element('section', { className: 'down-screen', hidden: true }, [
      element('h2', { textContent: text.title }),
      element('p', { textContent: text.cost }),
      this.dropped,
    ]);
  }

  open(hasDropped: boolean): void {
    this.dropped.hidden = !hasDropped;
    this.root.hidden = false;
  }

  close(): void {
    this.root.hidden = true;
  }
}
