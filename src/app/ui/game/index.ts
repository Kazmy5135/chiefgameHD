import { playerSettings, type CreateGameUi } from '#game';
import { reopen } from '../../session.ts';
import { GameScreens } from './gameUi.ts';
import { TEXTS } from './texts.ts';

/** 标题、战斗界面、暂停、倒地、结账。 */
export const createGameUi: CreateGameUi = (host, controls) =>
  new GameScreens({
    host,
    canvas: document.querySelector<HTMLCanvasElement>('#view')!,
    controls,
    text: TEXTS,
    settings: playerSettings(),
    tour: () => reopen({ view: '1' }),
  });
