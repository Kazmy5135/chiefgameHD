import { PLAY_TIERS, type Settings } from '#game';
import { element } from '../element.ts';
import { plate, type Screen } from './menu.ts';
import type { UiText } from './text.ts';
import { controlList } from './titleScreen.ts';

export interface PauseActions {
  resume(): void;
  restart(): void;
  leave(): void;
}

interface Slider {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  /** 旁边写的数。 */
  show(value: number): string;
  change(value: number): void;
}

/** 暂停：继续、重来、回标题，和记在本机的几样设置。 */
export class PauseMenu implements Screen {
  readonly root: HTMLElement;
  readonly first: HTMLButtonElement;
  private readonly text: UiText['pause'];
  private readonly note = element('p', { className: 'note', role: 'status' });

  constructor(text: UiText, settings: Settings, actions: PauseActions) {
    this.text = text.pause;
    this.first = plate(text.pause.resume, actions.resume);
    this.root = element('section', { className: 'pause-screen', hidden: true }, [
      element('div', { className: 'board' }, [
        element('h2', { textContent: text.pause.title }),
        element('nav', {}, [
          this.first,
          this.confirmed(text.pause.restart, actions.restart),
          this.confirmed(text.pause.leave, actions.leave),
        ]),
        this.note,
        element('div', { className: 'settings' }, this.sliders(settings).map(slider)),
        controlList(text.controls),
      ]),
    ]);
  }

  /** 每次打开都从头来：上回按过一次的「重来」不算。 */
  reset(): void {
    this.note.textContent = '';
    for (const button of this.root.querySelectorAll('.armed')) button.classList.remove('armed');
  }

  /** 会丢掉这一趟的，按两次才算；挪开就作罢。 */
  private confirmed(label: string, act: () => void): HTMLButtonElement {
    const button = plate(label, () => {
      if (button.classList.contains('armed')) {
        act();
        return;
      }
      this.reset();
      button.classList.add('armed');
      this.note.textContent = this.text.restartWarning;
    });
    button.addEventListener('blur', () => button.classList.contains('armed') && this.reset());
    return button;
  }

  private sliders(settings: Settings): Slider[] {
    const { quality, tiers, qualityNote, volume, music, effects, sensitivity } = this.text.settings;
    return [
      {
        label: quality,
        min: 0,
        max: PLAY_TIERS.length - 1,
        step: 1,
        value: PLAY_TIERS.indexOf(settings.quality),
        show: (value) => tiers[PLAY_TIERS[value]],
        change: (value) => {
          settings.change({ quality: PLAY_TIERS[value] });
          this.note.textContent = qualityNote;
        },
      },
      loudness(volume, settings.volume, (value) => settings.change({ volume: value })),
      loudness(music, settings.music, (value) => settings.change({ music: value })),
      loudness(effects, settings.effects, (value) => settings.change({ effects: value })),
      {
        label: sensitivity,
        min: 0.2,
        max: 3,
        step: 0.1,
        value: settings.sensitivity,
        show: (value) => value.toFixed(1),
        change: (value) => settings.change({ sensitivity: value }),
      },
    ];
  }
}

function loudness(label: string, value: number, change: (value: number) => void): Slider {
  return {
    label,
    min: 0,
    max: 1,
    step: 0.05,
    value,
    show: (share) => String(Math.round(share * 100)),
    change,
  };
}

function slider({ label, min, max, step, value, show, change }: Slider): HTMLElement {
  const output = element('output');
  const input = element('input', { type: 'range' });
  Object.assign(input, { min: String(min), max: String(max), step: String(step), value: String(value) });
  const refresh = (): void => {
    output.textContent = show(input.valueAsNumber);
    input.style.setProperty('--at', String((input.valueAsNumber - min) / (max - min)));
  };
  input.addEventListener('input', () => {
    refresh();
    change(input.valueAsNumber);
  });
  refresh();
  return element('label', {}, [element('span', { textContent: label }), input, output]);
}
