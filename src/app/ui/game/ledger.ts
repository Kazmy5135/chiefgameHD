import type { Good, Settlement } from '#game';
import { element } from '../element.ts';
import { plate, type Screen } from './menu.ts';
import { clockTime, fill, lookUp, money, qualityName, type UiText } from './text.ts';

/** 账页至少印这么多格，没写到的空着。 */
const PAGE_ROWS = 6;

export interface LedgerRow {
  readonly kind: string;
  readonly count: number;
  readonly quality: number;
  /** 平均下来一份多少。 */
  readonly unit: number;
  readonly sum: number;
}

/** 一行一样肉：同一样的合起来，成色和单价取平均，贵的在前。 */
export function ledgerRows(goods: readonly Good[]): LedgerRow[] {
  return [...Map.groupBy(goods, ({ kind }) => kind)]
    .map(([kind, pieces]) => {
      const count = pieces.length;
      const sum = pieces.reduce((total, { price }) => total + Math.round(price), 0);
      const quality = pieces.reduce((total, piece) => total + piece.quality, 0) / count;
      return { kind, count, quality, unit: sum / count, sum };
    })
    .sort((a, b) => b.sum - a.sum);
}

/** 老莫看完账说的那句。 */
export function verdict(
  { late, tiers }: UiText['verdicts'],
  { outcome, deaths }: Settlement,
  total: number,
): string {
  if (outcome === 'collapsed') return late;
  const tier = tiers.find(({ from, maxFalls = Infinity }) => total >= from && deaths <= maxFalls);
  if (!tier) throw new Error('content/ui/ 的 verdicts 里没有兜底的一档');
  return tier.text;
}

/** 结账：老莫的账本。 */
export class Ledger implements Screen {
  readonly root: HTMLElement;
  readonly first: HTMLButtonElement;
  private readonly text: UiText;
  private readonly body = element('tbody');
  private readonly total = element('td', { colSpan: 2 });
  private readonly remarks = element('p', { className: 'remarks' });
  private readonly verdict = element('p', { className: 'verdict' });

  constructor(text: UiText, actions: { readonly again: () => void; readonly leave: () => void }) {
    this.text = text;
    const { title, place, columns, total, again, leave } = text.ledger;
    this.first = plate(again, actions.again);
    const heads = [columns.meat, columns.quality, columns.unit, columns.sum];
    const table = element('table', {}, [
      element('thead', {}, [
        element(
          'tr',
          {},
          heads.map((head) => element('th', { textContent: head })),
        ),
      ]),
      this.body,
      element('tfoot', {}, [
        element('tr', {}, [element('th', { textContent: total, colSpan: 2 }), this.total]),
      ]),
    ]);
    this.root = element('section', { className: 'ledger-screen', hidden: true }, [
      element('article', { className: 'page' }, [
        element('header', {}, [
          element('h2', { textContent: title }),
          element('span', { textContent: place }),
        ]),
        table,
        this.remarks,
        this.verdict,
      ]),
      element('nav', {}, [this.first, plate(leave, actions.leave)]),
    ]);
  }

  fill(settlement: Settlement): void {
    const { nothing, currency, falls, noFalls, time } = this.text.ledger;
    // 门合了，货留在里面，账上什么都没有
    const rows = ledgerRows(settlement.outcome === 'delivered' ? settlement.goods : []);
    const total = rows.reduce((sum, row) => sum + row.sum, 0);
    const lines = rows.map((row) => this.line(row));
    const empty = element('tr', { className: 'nothing' }, [
      element('td', { colSpan: 4, textContent: nothing }),
    ]);
    const written = lines.length > 0 ? lines : [empty];
    const blanks = Array.from({ length: Math.max(PAGE_ROWS - written.length, 0) }, () =>
      element('tr', {}, [element('td', { colSpan: 4 })]),
    );
    this.body.replaceChildren(...written, ...blanks);
    this.total.textContent = `${money(total)} ${currency}`;
    this.remarks.textContent = [
      settlement.deaths > 0 ? fill(falls, { count: settlement.deaths }) : noFalls,
      fill(time, { time: clockTime(settlement.seconds) }),
    ].join('　');
    this.verdict.textContent = verdict(this.text.verdicts, settlement, total);
  }

  private line({ kind, count, quality, unit, sum }: LedgerRow): HTMLElement {
    const name = lookUp(this.text.meats, kind, '肉') + (count > 1 ? ` ×${count}` : '');
    const cells = [name, qualityName(this.text, quality), money(unit), money(sum)];
    return element(
      'tr',
      {},
      cells.map((cell) => element('td', { textContent: cell })),
    );
  }
}
