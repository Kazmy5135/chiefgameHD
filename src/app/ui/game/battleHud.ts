import type { GameEvent, GameState, Prompt } from '#game';
import { element } from '../element.ts';
import { BossBar } from './bossBar.ts';
import { Crosshair } from './crosshair.ts';
import { replay, setClass, setHidden, setShare, setText, whenChanged } from './draw.ts';
import { WeatherGauge } from './gauge.ts';
import { HurtMarks } from './hurtMarks.ts';
import { Patience } from './patience.ts';
import { clockTime, lookUp, type UiText } from './text.ts';
import { Tips } from './tips.ts';
import { Vitals } from './vitals.ts';
import { bearing, Waymark } from './waymark.ts';

/** 裂隙剩这么多秒，钟变红。 */
const RIFT_LOW = 180;
/** 一句话留多久：起步加上每个字，毫秒。 */
const LINE_MS = 1800;
const LINE_MS_PER_CHARACTER = 130;
/** 没有方向的伤：淋雨、泡水。 */
const NO_DIRECTION: ReadonlySet<string> = new Set(['scald', 'drown']);

/** 打起来时盖在画面上的一层。 */
export class BattleHud {
  readonly root: HTMLElement;
  private readonly text: UiText;
  private readonly gauge: WeatherGauge;
  private readonly vitals: Vitals;
  private readonly crosshair = new Crosshair();
  private readonly boss: BossBar;
  private readonly tips: Tips;
  private readonly hurtMarks = new HurtMarks();
  private readonly waymark = new Waymark();
  private readonly patience = new Patience();
  private readonly prompt = element('div', { className: 'prompt', hidden: true });
  private readonly verb = element('span');
  private readonly line = element('p', { className: 'line', role: 'status' });
  private readonly setObjective;
  private readonly setRift;
  private readonly isRiftLow;
  private readonly hidePrompt = setHidden(this.prompt);
  private readonly setVerb = setText(this.verb);
  private readonly isWorking = setClass(this.prompt, 'held');
  private readonly progress = setShare(this.prompt, '--hold', 100);
  private readonly isScalded;
  private lineTimer = 0;

  constructor(text: UiText) {
    this.text = text;
    this.gauge = new WeatherGauge(text.weather);
    this.vitals = new Vitals(text);
    this.boss = new BossBar(text.boss);
    this.tips = new Tips(text.tips);
    this.prompt.append(element('kbd', { textContent: 'E' }), this.verb);
    const goal = element('span');
    const objective = element('p', { className: 'objective' }, [goal, this.waymark.root]);
    const rift = element('output');
    const riftClock = element('div', { className: 'rift' }, [
      element('span', { textContent: text.rift }),
      rift,
    ]);
    const scald = element('div', { className: 'scald' });
    this.root = element('div', { className: 'battle', hidden: true }, [
      scald,
      objective,
      this.gauge.root,
      riftClock,
      this.hurtMarks.root,
      this.crosshair.root,
      this.prompt,
      this.tips.root,
      this.vitals.root,
      element('div', { className: 'foot' }, [this.line, this.boss.root]),
    ]);
    this.setObjective = whenChanged((id: string) => {
      goal.textContent = lookUp(text.objectives, id, '目标');
      replay(objective, 'fresh');
    });
    this.setRift = setText(rift);
    this.isRiftLow = setClass(riftClock, 'low');
    this.isScalded = setClass(scald, 'on');
  }

  /** 玩着的时候每帧一次。 */
  update(state: GameState, elapsed: number): void {
    const { hunter, sky, timeLeft } = state;
    this.gauge.update(sky, hunter.isSheltered, state.boss?.stage === 'soft');
    this.vitals.update(hunter, elapsed);
    this.crosshair.update(hunter);
    this.boss.update(state.boss, elapsed);
    this.tips.update(elapsed);
    this.setObjective(state.objective);
    this.waymark.update(state);
    this.setRift(clockTime(timeLeft));
    this.isRiftLow(timeLeft <= RIFT_LOW);
    this.isScalded(hunter.isScalded);
    this.updatePrompt(state.prompt);
  }

  hear(event: GameEvent, state: GameState): void {
    this.tips.hear(event, state);
    if (this.patience.runsOut(event)) this.say('wait_slam');
    if (event.type === 'line') this.say(event.id);
    else if (event.type === 'gained') this.vitals.take(event.good);
    else if (event.type === 'spoiled') this.vitals.spoil();
    else if (event.type === 'hurt' && !NO_DIRECTION.has(event.kind)) {
      // direction 是力推人的方向，打过来的那边正相反
      const [x, y, z] = event.direction;
      this.hurtMarks.show(bearing(state.camera.forward, [-x, -y, -z]));
    }
  }

  private say(id: string): void {
    const words = lookUp(this.text.lines, id, '台词');
    this.line.replaceChildren(element('b', { textContent: this.text.speaker }), words);
    this.line.classList.add('shown');
    window.clearTimeout(this.lineTimer);
    const shownFor = LINE_MS + words.length * LINE_MS_PER_CHARACTER;
    this.lineTimer = window.setTimeout(() => this.line.classList.remove('shown'), shownFor);
  }

  private updatePrompt(prompt: Prompt | undefined): void {
    this.hidePrompt(prompt === undefined);
    if (!prompt) return;
    this.setVerb(lookUp(this.text.verbs, prompt.verb, '动作'));
    this.isWorking(prompt.progress !== undefined);
    this.progress(prompt.progress ?? 0);
  }
}
