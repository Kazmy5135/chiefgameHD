import { element } from '../element.ts';
import { plate, type Screen } from './menu.ts';
import type { UiText } from './text.ts';

/** 标题：实景做底，字压在水面上。 */
export class TitleScreen implements Screen {
  readonly root: HTMLElement;
  readonly first: HTMLButtonElement;

  constructor(text: UiText, actions: { readonly play: () => void; readonly tour: () => void }) {
    this.first = plate(text.title.play, actions.play);
    this.root = element('section', { className: 'title-screen', hidden: true }, [
      element('div', { className: 'sign' }, [
        element('h1', { textContent: text.title.name }),
        element('nav', {}, [this.first, plate(text.title.tour, actions.tour)]),
      ]),
      controlList(text.controls),
    ]);
  }
}

/** 键位一览，标题和暂停共用。 */
export function controlList(controls: UiText['controls']): HTMLElement {
  return element(
    'dl',
    { className: 'controls' },
    controls.map(({ keys, does }) =>
      element('div', {}, [
        element(
          'dt',
          {},
          keys.map((key) => element('kbd', { textContent: key })),
        ),
        element('dd', { textContent: does }),
      ]),
    ),
  );
}
