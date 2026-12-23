import { readJson, type GameEvent, type GameState } from '#game';
import { element } from '../element.ts';
import { lookUp, type UiText } from './text.ts';

const KEY = 'chiefgame.learned';
/** 一直没照做，也不老挂在那儿，秒。 */
const SHOWN_SECONDS = 14;

/** 做到什么算学会了。 */
const LEARNED: Readonly<Record<string, (event: GameEvent, state: GameState) => boolean>> = {
  shelter: (_, { sky, hunter }) => sky.stage === 'rain' && hunter.isSheltered,
  hook: (event) => event.type === 'hook' && event.step === 'latched',
  anchor: (event) => event.type === 'cable' && event.turn === event.turns,
  carve: (event) => event.type === 'cut' && event.isDone,
};

/** 第一次遇到才出的条子。照着做过一次就记在本机，不再出。 */
export class Tips {
  readonly root = element('aside', { className: 'tip', role: 'status' });
  private readonly text: UiText['tips'];
  private readonly storage: Storage;
  private readonly learned: Set<string>;
  private shownFor = 0;
  private current: string | undefined;

  constructor(text: UiText['tips'], storage: Storage = localStorage) {
    this.text = text;
    this.storage = storage;
    const saved = readJson(storage, KEY);
    this.learned = new Set(Array.isArray(saved) ? saved.map(String) : []);
  }

  hear(event: GameEvent, state: GameState): void {
    for (const [id, isLearned] of Object.entries(LEARNED))
      if (!this.learned.has(id) && isLearned(event, state)) this.learn(id);
    if (event.type === 'tip' && !this.learned.has(event.id)) this.open(event.id);
    if (event.type === 'restarted') this.close();
  }

  update(elapsed: number): void {
    if (this.current === undefined) return;
    this.shownFor += elapsed;
    if (this.shownFor > SHOWN_SECONDS) this.close();
  }

  private open(id: string): void {
    const { title, text } = lookUp(this.text, id, '提示');
    this.current = id;
    this.shownFor = 0;
    this.root.replaceChildren(element('b', { textContent: title }), element('p', { textContent: text }));
    this.root.classList.add('shown');
  }

  private close(): void {
    this.current = undefined;
    this.root.classList.remove('shown');
  }

  private learn(id: string): void {
    this.learned.add(id);
    this.storage.setItem(KEY, JSON.stringify([...this.learned]));
    if (this.current === id) this.close();
  }
}
