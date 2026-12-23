import { element } from '../element.ts';
import { replay, svg } from './draw.ts';

/** 同时最多标几个方向。 */
const MARKS = 4;
/** 印子往准星收多少，画板单位，画板半径 200。 */
const INWARD = 50;
const DEGREES = 180 / Math.PI;

/** 从哪边挨了打：准星外面一圈，朝着那边的一道血印。 */
export class HurtMarks {
  readonly root: HTMLElement;
  private readonly marks: readonly SVGElement[];
  private next = 0;

  constructor() {
    this.marks = Array.from({ length: MARKS }, () =>
      svg('g', { class: 'mark' }, [
        svg('path', {
          d: 'M-78 -134 Q0 -196 78 -134 Q40 -158 16 -153 L5 -166 L-9 -154 Q-44 -156 -78 -134 Z',
        }),
        svg('path', { d: 'M-42 -178 Q4 -202 48 -174 Q6 -187 -42 -178 Z' }),
      ]),
    );
    const turned = this.marks.map((mark) =>
      svg('g', {}, [svg('g', { transform: `translate(0 ${INWARD})` }, [mark])]),
    );
    this.root = element('div', { className: 'hurt' }, [
      svg('svg', { viewBox: '-200 -200 400 400', 'aria-hidden': 'true' }, turned),
    ]);
  }

  /** angle 是打过来的方向相对镜头的角度，弧度：0 是正前方，往右为正。 */
  show(angle: number): void {
    const mark = this.marks[this.next];
    this.next = (this.next + 1) % MARKS;
    (mark.parentNode!.parentNode as SVGElement).setAttribute(
      'transform',
      `rotate(${(angle * DEGREES).toFixed(0)})`,
    );
    replay(mark, 'shown');
  }
}
