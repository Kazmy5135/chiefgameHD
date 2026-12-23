import type { Good, HunterState } from '#game';
import { element } from '../element.ts';
import { replay, setClass, setHidden, setShare, setText } from './draw.ts';
import { lookUp, money, qualityName, type UiText } from './text.ts';

/** 血低于这个比例，管子里的颜色开始跳。 */
const LOW_HEALTH = 0.3;
/** 满血以后多久淡下去，秒。 */
const REST_SECONDS = 5;
const TAKEN_SHOWN_MS = 4000;

/** 左下角：锅炉水位管那样的血，扛着的肉挂的签子，刚割到的几样。 */
export class Vitals {
  readonly root: HTMLElement;
  private readonly text: UiText;
  private readonly tube = element('div', { className: 'tube' }, [
    element('i', { className: 'lost' }),
    element('i', { className: 'blood' }),
    element('i', { className: 'marks' }),
  ]);
  private readonly tag: HTMLElement;
  private readonly taken = element('ul', { className: 'taken' });
  private readonly share = setShare(this.tube, '--health');
  private readonly amount;
  private readonly isLow = setClass(this.tube, 'low');
  private readonly isResting;
  private readonly hideTag;
  private readonly meat;
  private readonly quality;
  private readonly price;
  private readonly qualityShare;
  private fullFor = 0;

  constructor(text: UiText) {
    this.text = text;
    const amount = element('output');
    const [meat, quality, price] = ['meat', 'quality', 'price'].map((className) =>
      element('span', { className }),
    );
    this.tag = element('div', { className: 'tag', hidden: true }, [meat, quality, price, element('i')]);
    const health = element('div', { className: 'health' }, [
      element('span', { textContent: text.health }),
      this.tube,
      amount,
    ]);
    this.root = element('div', { className: 'vitals' }, [this.taken, this.tag, health]);
    this.amount = setText(amount);
    this.isResting = setClass(health, 'resting');
    this.hideTag = setHidden(this.tag);
    this.meat = setText(meat);
    this.quality = setText(quality);
    this.price = setText(price);
    this.qualityShare = setShare(this.tag, '--quality', 100);
  }

  update({ health, healthMax, carrying }: HunterState, elapsed: number): void {
    this.fullFor = health >= healthMax ? this.fullFor + elapsed : 0;
    this.share(health / healthMax);
    this.amount(String(Math.ceil(Math.max(health, 0))));
    this.isLow(health / healthMax < LOW_HEALTH);
    this.isResting(this.fullFor > REST_SECONDS);
    this.updateTag(carrying);
  }

  /** 割到一样肉，记一笔，过几秒自己擦掉。 */
  take({ kind, price }: Good): void {
    const name = lookUp(this.text.meats, kind, '肉');
    const line = element('li', {}, [
      element('span', { textContent: name }),
      element('b', { textContent: money(price) }),
    ]);
    this.taken.append(line);
    window.setTimeout(() => line.remove(), TAKEN_SHOWN_MS);
  }

  /** 扛着的淋掉了一档。 */
  spoil(): void {
    replay(this.tag, 'losing');
  }

  private updateTag(good: Good | undefined): void {
    this.hideTag(good === undefined);
    if (!good) return;
    this.meat(lookUp(this.text.meats, good.kind, '肉'));
    this.quality(qualityName(this.text, good.quality));
    this.price(money(good.price));
    this.qualityShare(good.quality);
  }
}
