/** 玩法和别的模块之间的约定。只有类型、事件本和读它们的函数，不含玩法；插件、界面从 `#game` 引入。 */
export { Game, GameEventReader, gameState, type GameData } from './components.ts';
export type { CreateGameUi, GameControls, GameUi } from './controls.ts';
export { GameEventLog, type GameEvent, type GameEventType, type GameRecord, type Surface } from './events.ts';
export type * from './state.ts';
export {
  PLAY_TIERS,
  playerSettings,
  readJson,
  Settings,
  type PlayTier,
  type SettingsData,
} from './settings.ts';
