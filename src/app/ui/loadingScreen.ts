/** 载入时盖在画面上的一层。结构写在 index.html 里，脚本还没到就能看见。 */
export class LoadingScreen {
  private readonly root = document.querySelector<HTMLElement>('#loading')!;
  private readonly status = document.querySelector<HTMLElement>('#loading-status')!;

  /** done 为 0–1；说清正在做什么。 */
  show(status: string, done: number): void {
    this.status.textContent = status;
    this.root.style.setProperty('--done', String(done));
  }

  /** 淡出，露出画面。 */
  finish(): void {
    this.root.classList.add('done');
    this.root.addEventListener('transitionend', () => (this.root.hidden = true), { once: true });
  }

  fail(reason: string): void {
    this.root.classList.add('failed');
    this.status.textContent = reason;
  }
}
