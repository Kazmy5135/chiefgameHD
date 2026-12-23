import type { BossState } from '#game';
import { element } from '../element.ts';
import { setClass, setHidden, setShare, setText } from './draw.ts';
import { lookUp, type UiText } from './text.ts';

/** 它死了以后血条再留几秒。 */
const DEATH_SHOWN = 2.5;

/** 旧王的血，和它现在打不打得动。 */
export class BossBar {
  readonly root: HTMLElement;
  private readonly text: UiText['boss'];
  private readonly hide;
  private readonly stage;
  private readonly count;
  private readonly isSoft;
  private readonly health;
  private readonly softness;
  private deadFor = 0;

  constructor(text: UiText['boss']) {
    this.text = text;
    const stage = element('span', { className: 'stage' });
    const count = element('output');
    this.root = element('div', { className: 'boss', hidden: true }, [
      element('div', { className: 'heading' }, [
        element('b', { textContent: text.name }),
        element('span', {}, [stage, count]),
      ]),
      element('div', { className: 'strap' }, [
        element('i', { className: 'lost' }),
        element('i', { className: 'blood' }),
      ]),
      element('div', { className: 'softness' }),
    ]);
    this.hide = setHidden(this.root);
    this.stage = setText(stage);
    this.count = setText(count);
    this.isSoft = setClass(this.root, 'soft');
    this.health = setShare(this.root, '--health', 400);
    this.softness = setShare(this.root, '--softness');
  }

  update(boss: BossState | undefined, elapsed: number): void {
    this.deadFor = boss?.stage === 'dying' ? this.deadFor + elapsed : 0;
    const isShown = boss !== undefined && this.deadFor < DEATH_SHOWN;
    this.hide(!isShown);
    if (!isShown) return;
    this.stage(lookUp(this.text.stages, boss.stage, '旧王的步骤'));
    this.count(countOf(boss));
    this.isSoft(boss.stage === 'soft');
    this.health(boss.health / boss.healthMax);
    this.softness(boss.softTotal > 0 ? boss.softLeft / boss.softTotal : 0);
  }
}

/** 这一步的数：断了几条、绕了几圈、还软几秒。 */
function countOf({ stage, limbs, cable, softLeft }: BossState): string {
  if (stage === 'legs') return `${limbs.severed} / ${limbs.needed}`;
  if (stage === 'drag') return `${cable.turns} / ${cable.needed}`;
  if (stage === 'soft') return String(Math.ceil(softLeft));
  return '';
}
