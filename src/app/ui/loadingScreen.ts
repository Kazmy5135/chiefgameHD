import { reopen } from '../session.ts';
import { element } from './element.ts';

/** 载入时盖在画面上的一层，出错时也用它说明。结构写在 index.html 里，脚本还没到就能看见。 */
export class LoadingScreen {
  private readonly root = document.querySelector<HTMLElement>('#loading')!;
  private readonly status = document.querySelector<HTMLElement>('#loading-status')!;

  set title(title: string) {
    this.root.querySelector('h1')!.textContent = title;
  }

  /** done 为 0–1；说清正在做什么。 */
  show(status: string, done: number): void {
    this.status.textContent = status;
    this.root.style.setProperty('--done', String(done));
  }

  /** 淡出，露出画面。 */
  finish(): void {
    if (this.hasFailed) return;
    this.root.classList.add('done');
    const hide = (): void => {
      this.root.hidden = !this.hasFailed;
    };
    this.root.addEventListener('transitionend', hide, { once: true });
  }

  /** 盖回来，说明原因，给一个重开的按钮。一处坏了常常带出一串错，只说第一个。 */
  fail(reason: string): void {
    if (this.hasFailed) return;
    this.root.hidden = false;
    this.root.classList.remove('done');
    this.root.classList.add('failed');
    this.status.textContent = reason;
    const button = element('button', { type: 'button', textContent: '重新打开' });
    button.addEventListener('click', () => reopen({}));
    this.root.append(button);
    // 走路时鼠标锁在画面里，点不到按钮
    document.exitPointerLock();
  }

  private get hasFailed(): boolean {
    return this.root.classList.contains('failed');
  }
}
