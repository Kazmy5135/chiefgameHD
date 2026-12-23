import type { GameControls, GameEvent, GameMode, GameState, GameUi, Settings } from '#game';
import { element } from '../element.ts';
import { BattleHud } from './battleHud.ts';
import { DownScreen } from './downScreen.ts';
import './game.css';
import { Ledger } from './ledger.ts';
import { bindMenuKeys, openMenu, type Screen } from './menu.ts';
import { MouseGrip } from './mouseGrip.ts';
import { PauseMenu } from './pauseMenu.ts';
import { Rehearsal } from './rehearsal.ts';
import type { UiText } from './text.ts';
import { TitleScreen } from './titleScreen.ts';

export interface GameUiOptions {
  readonly host: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly controls: GameControls;
  readonly text: UiText;
  readonly settings: Settings;
  /** 去参观。 */
  readonly tour: () => void;
}

/**
 * 玩的时候的全部界面。露哪一屏只看 GameState.mode，按钮只发指令；
 * 鼠标锁定和 Esc 也归它管：鼠标放开就是暂停。
 */
export class GameScreens implements GameUi {
  private readonly controls: GameControls;
  private readonly grip: MouseGrip;
  private readonly text: UiText;
  private battle: BattleHud;
  private down: DownScreen;
  private readonly pause: PauseMenu;
  private readonly ledger: Ledger;
  private readonly screens: Readonly<Record<Exclude<GameMode, 'playing'>, Screen>>;
  private readonly regrip: HTMLElement;
  private readonly rehearsal: Rehearsal;
  private mode: GameMode | undefined;
  /** 正在等浏览器锁鼠标、等玩法从头来，这会儿再按什么都不算。 */
  private isBusy = false;

  constructor({ host, canvas, controls, text, settings, tour }: GameUiOptions) {
    this.controls = controls;
    this.text = text;
    this.grip = new MouseGrip(canvas, () => this.askPause());
    this.battle = new BattleHud(text);
    this.down = new DownScreen(text.down);
    const restart = (): void =>
      void this.enter(async () => {
        await controls.restart();
        // 从暂停里重来，前后都是在玩，光看 mode 认不出换了一趟
        this.mode = undefined;
      });
    const leave = (): void => void this.once(() => controls.leave());
    const title = new TitleScreen(text, { play: () => void this.enter(() => controls.start()), tour });
    this.pause = new PauseMenu(text, settings, { resume: () => void this.resume(), restart, leave });
    this.ledger = new Ledger(text, { again: restart, leave });
    this.screens = { title, paused: this.pause, settled: this.ledger };
    this.regrip = element('p', { className: 'regrip', hidden: true, textContent: text.pause.regrip });
    const screens = Object.values(this.screens);
    const root = element('div', { id: 'game' }, [
      this.battle.root,
      this.down.root,
      ...screens.map((screen) => screen.root),
      this.regrip,
    ]);
    host.append(root);
    const shown = [this.battle.root, this.down.root, this.pause.root, this.ledger.root];
    this.rehearsal = new Rehearsal(root, shown, text.tips);
    screens.forEach(bindMenuKeys);
    window.addEventListener('keydown', (event) => this.onKey(event));
    window.addEventListener('pointerdown', () => this.onPress());
    window.addEventListener('blur', () => this.askPause());
  }

  /** 每帧画完调一次；停着、在标题时也调。 */
  refresh(elapsed: number): void {
    this.rehearsal.step();
    const { state } = this.controls;
    if (state.mode !== this.mode) this.show(state);
    const events = this.controls.takeEvents();
    // 倒下时时间正好用完，「倒下」和「结账」一起到：一趟完了，它的消息就不听了
    if (isBetweenRuns(state.mode)) return;
    for (const event of events) this.battle.hear(event, state);
    this.followFall(events);
    if (state.mode === 'playing') this.battle.update(state, elapsed);
  }

  /** 倒下盖上，爬起来揭开。扛着的会在倒下的同一刻掉在原地。 */
  private followFall(events: readonly GameEvent[]): void {
    for (const { type } of events) {
      if (type === 'down') this.fall(events.some((event) => event.type === 'dropped'));
      if (type === 'respawned') this.getUp();
    }
  }

  private fall(hasDropped: boolean): void {
    this.down.open(hasDropped);
    this.battle.root.classList.add('fallen');
  }

  private getUp(): void {
    this.down.close();
    this.battle.root.classList.remove('fallen');
  }

  /** 上一趟留下的全部不要：战斗界面和倒下那屏重新做，不去一样样收。 */
  private startClean(): void {
    const [battle, down] = [new BattleHud(this.text), new DownScreen(this.text.down)];
    this.battle.root.replaceWith(battle.root);
    this.down.root.replaceWith(down.root);
    this.battle = battle;
    this.down = down;
  }

  private show(state: GameState): void {
    const { mode, settlement } = state;
    if (isBetweenRuns(mode) || isBetweenRuns(this.mode)) this.startClean();
    this.mode = mode;
    if (mode !== 'playing') this.grip.letGo();
    if (mode === 'paused') this.pause.reset();
    if (settlement) this.ledger.fill(settlement);
    this.battle.root.hidden = isBetweenRuns(mode);
    this.battle.root.classList.toggle('frozen', mode === 'paused');
    this.regrip.hidden = true;
    for (const [name, screen] of Object.entries(this.screens)) {
      if (name === mode) openMenu(screen);
      else screen.root.hidden = true;
    }
    // 焦点留在按钮上的话，空格会再按它一次
    if (mode === 'playing') (document.activeElement as HTMLElement | null)?.blur();
  }

  private askPause(): void {
    if (this.controls.state.mode === 'playing') this.controls.pause();
  }

  /** 锁上鼠标，再进去玩。锁不上也让玩，之后点一下画面补上。 */
  private enter(start: () => void | Promise<void>): Promise<void> {
    return this.once(async () => {
      await this.grip.take();
      await start();
    });
  }

  /** 按 Esc 回来的，浏览器不给锁鼠标，得请人点一下。 */
  private resume(): Promise<void> {
    return this.once(async () => {
      const isHeld = await this.grip.take();
      if (isHeld || navigator.userActivation.isActive) {
        this.controls.resume();
        return;
      }
      this.pause.root.hidden = true;
      this.regrip.hidden = false;
    });
  }

  private onPress(): void {
    if (!this.regrip.hidden) void this.enter(() => this.controls.resume());
    else if (this.mode === 'playing') void this.once(() => this.grip.take());
  }

  private onKey({ code, repeat }: KeyboardEvent): void {
    if (repeat) return;
    // 鼠标锁着时 Esc 由浏览器收走，变成「鼠标放开了」；没锁上时才到这里
    if (code === 'Escape') {
      if (this.mode === 'playing') this.askPause();
      else if (this.mode === 'paused') void this.resume();
    } else if (!this.regrip.hidden) this.onPress();
  }

  private async once(act: () => unknown): Promise<void> {
    if (this.isBusy) return;
    this.isBusy = true;
    try {
      await act();
    } finally {
      this.isBusy = false;
    }
  }
}

/** 不在一趟里：在标题、在结账，或者刚换了一趟还没露面。 */
function isBetweenRuns(mode: GameMode | undefined): boolean {
  return mode === undefined || mode === 'title' || mode === 'settled';
}
